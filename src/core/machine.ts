// A table whose rows each run an xstate machine, keyed by the row's primary key. Restate runs the
// machines, as objects that only the SDK's own calls reach.
import * as restate from "@restatedev/restate-sdk";
import { createMachineObject } from "@restatedev/xstate";
import { getTableColumns, getTableName } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { AnyStateMachine } from "xstate";
import { fail } from "../connectors/context.ts";
import { record } from "../connectors/database.ts";
import type { OperationContext } from "./app.ts";

// A row's machine, as the SDK calls it: create starts it with the row's values, and send sends it an
// event
interface Calls {
	create: (
		ctx: restate.ObjectContext,
		values: Record<string, unknown>,
	) => Promise<void>;
	send: (ctx: restate.ObjectContext, event: { type: string }) => Promise<void>;
}

export interface Machine {
	name: string;
	table: PgTable;
	primary: PgColumn;
	// The machine for each row, and the objects its turns run on
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	internals: restate.VirtualObjectDefinition<string, any>[];
	// Writes a row, then starts its machine with the row's values. The row's key is the start's
	// idempotency key, so the same insert sent again starts nothing more.
	insert: (
		ctx: OperationContext,
		values: Record<string, unknown>,
	) => Promise<void>;
	// Sends a row's machine an event. A row whose state has no such event ignores it.
	send: (ctx: OperationContext, id: string, event: string) => Promise<void>;
}

// inserted holds the values a new row gets that a client doesn't write, such as its first status.
// turns are the turns the machine's actors take, which run beside it.
export function machine(
	table: PgTable,
	logic: AnyStateMachine,
	options: {
		inserted: Record<string, unknown>;
		turns: { object: Machine["internals"][number] }[];
	},
): Machine {
	const name = getTableName(table);
	const columns = getTableColumns(table);
	const primary = Object.values(columns).find((column) => column.primary);
	if (!primary) throw new Error(`${name} has no primary key`);
	const primaryKey = Object.keys(columns).find(
		(key) => columns[key] === primary,
	);
	const object = createMachineObject(name, logic, {
		journalRetention: { days: 30 },
		ingressPrivate: true,
	}) as unknown as restate.VirtualObjectDefinition<string, Calls>;

	// Writes a new row. A row with its key already is left as it is, so this is safe to repeat. A row
	// that breaks one of the table's constraints, which Postgres reports in SQLSTATE class 23, is
	// turned away for good.
	const write = async (values: Record<string, unknown>): Promise<void> => {
		try {
			await record
				.insert(table)
				.values({ ...values, ...options.inserted })
				.onConflictDoNothing();
		} catch (error) {
			const cause = ((error as { cause?: unknown }).cause ?? error) as {
				code?: string;
				message?: string;
			};
			if (cause.code?.startsWith("23"))
				fail(cause.message ?? `${name} row turned away`);
			throw error;
		}
	};

	return {
		name,
		table,
		primary,
		internals: [object, ...options.turns.map((turn) => turn.object)],
		insert: async (ctx, values) => {
			const id = String(values[primaryKey ?? ""]);
			await ctx.run(`insert ${name}`, () => write(values));
			await ctx
				.objectClient(object, id)
				.create(values, restate.rpc.opts({ idempotencyKey: id }));
		},
		send: async (ctx, id, event) => {
			await ctx.objectClient(object, id).send({ type: event });
		},
	};
}
