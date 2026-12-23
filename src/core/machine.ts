// A workflow's machine, built when the server starts: an xstate machine for each row of the workflow's
// table, keyed by the row's primary key, which writes each status it enters to the row. Restate runs the
// machines, and the turns their decisions take, as objects that only the core's own calls reach.
import * as restate from "@restatedev/restate-sdk";
import { createMachineObject } from "@restatedev/xstate";
import { and, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgAsyncWithReplicas, PgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-orm/zod";
import { setup } from "xstate";
import { z } from "zod";
import { fail } from "../connectors/context.ts";
import { task, turn } from "./actors.ts";
import type { Row, Value } from "./sources.ts";
import { check, type Workflow } from "./workflow.ts";

// What an operation gets while it runs, which it passes on to the machine it calls. Restate gives it
// today.
type OperationContext = restate.Context;

// What a client can do to a workflow's rows, and its input
export interface Handler {
	input: z.ZodObject;
	// Each handler's run takes its own input type, which only any lets one type hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	run: (ctx: OperationContext, input: any) => Promise<void>;
}

// A workflow's machine, as the server runs it: what clients can do to its rows, and what runs beside it
export interface Machine {
	name: string;
	// The machine for each row, and the objects its turns run on
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	internals: restate.VirtualObjectDefinition<string, any>[];
	insert: Handler;
	update: Handler;
}

// A row's machine, as the core calls it: create starts it with the row's values, and send sends it an
// event
interface Calls {
	create: (
		ctx: restate.ObjectContext,
		values: Record<string, unknown>,
	) => Promise<void>;
	send: (ctx: restate.ObjectContext, event: { type: string }) => Promise<void>;
}

// The machine's state once a row's move fails for good. It isn't a status: the row gets the workflow's
// failed status.
const INVALID = "Invalid";

// What a row decided in a turn moves to, and the view's row it read, which the machine keeps
interface Decided<S> {
	to: S;
	read: Record<string, unknown>;
}

// db writes the workflow's table, and reads its views from the replica
export function machine<S extends string>(
	workflow: Workflow<S>,
	db: PgAsyncWithReplicas<NodePgDatabase>,
): Machine {
	const { status, failed } = workflow;
	const {
		table,
		name,
		columns,
		keyOf,
		primary,
		first,
		decided,
		events,
		after,
		statuses,
		inWorkflow,
		outside,
		from,
		unfinished,
		decisions,
		eventFor,
	} = check(workflow);

	// Moves a row to a status, from any of the statuses given. A row in any other status is left as it is,
	// so this is safe to repeat.
	const write = async (id: string, to: S, from: S[]): Promise<void> => {
		await db
			.update(table)
			.set({ [keyOf(status)]: to })
			.where(and(eq(primary, id), inArray(status, from)));
	};

	const statusOf = async (id: string): Promise<S | undefined> => {
		const row = (
			await db.select({ status }).from(table).where(eq(primary, id))
		).at(0);
		return row?.status as S | undefined;
	};

	// The view's row for a row of the table. The read waits until the view has every write to the primary
	// before it, so it counts the row in the status it has just entered.
	async function read(
		row: Row,
		values: Record<string, unknown>,
	): Promise<Record<string, unknown> | undefined> {
		const [read] = await db.$replica
			.select()
			.from(row.view)
			.where(eq(row.match, values[keyOf(row.by)]));
		return read;
	}

	const holds = (value: Value<boolean>, read: Record<string, unknown>) =>
		Boolean(read[value.key]) !== value.negated;

	interface Context {
		row: Record<string, unknown>;
		read: Record<string, Record<string, unknown>>;
	}
	const machineStates: Record<string, unknown> = {};

	// Each status decided by its moves is decided in a turn, on the view its moves read, for the row's
	// value of the view's per. A turn enters the status, reads the view, and writes the move it takes.
	const turns: Machine["internals"] = [];
	// Each actor has its own types, which only any lets one record hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const actors: Record<string, any> = {};
	for (const { state, moves, row } of decisions) {
		const decide = turn(row.name, row.per, {
			run: async (values, { step }): Promise<Decided<S>> => {
				const id = String(values[keyOf(primary)]);
				const entered = await step(`write ${state}`, async () => {
					await write(id, state, from(state));
					return (await statusOf(id)) ?? null;
				});
				if (entered === null) fail(`${name} has no row ${id}`);
				// An id used before has its outcome already
				if (entered !== state) fail(`${name} ${id} is already ${entered}`);
				const found = await step(
					`read ${row.name}`,
					async () => (await read(row, values)) ?? null,
				);
				if (found === null) fail(`${row.name} has no row for ${name} ${id}`);
				const move = moves.find(
					(move) => !move.when || holds(move.when, found),
				);
				if (!move) fail(`no move from ${state} holds for ${name} ${id}`);
				await step("write the outcome", () => write(id, move.to, [state]));
				return { to: move.to, read: found };
			},
			// A turn that fails or is cancelled fails its row before the next turn runs
			failed: (values, { step }) =>
				step(`write ${failed}`, () =>
					write(String(values[keyOf(primary)]), failed, unfinished),
				),
		});
		turns.push(decide.object);
		actors[`decide ${state}`] = decide.actor;

		// The machine keeps the row the turn read, for the statuses after it
		machineStates[state] = {
			invoke: {
				src: `decide ${state}`,
				input: ({ context }: { context: Context }) => context.row,
				onDone: ({
					output,
					context,
				}: {
					output: Decided<S>;
					context: Context;
				}) => ({
					target: output.to,
					context: {
						...context,
						read: { ...context.read, [row.name]: output.read },
					},
				}),
				onError: { target: INVALID },
			},
		};
	}

	// Every other status is written as the machine enters it, unless only a decision moves there
	for (const state of inWorkflow) {
		if (decided(state) || from(state).length === 0) continue;
		actors[`write ${state}`] = task(`write ${state}`, (id) =>
			write(id, state, from(state)),
		);
	}
	actors[INVALID] = task(`write ${failed}`, (id) =>
		write(id, failed, unfinished),
	);

	const delays: Record<string, (args: { context: Context }) => number> = {};
	for (const state of inWorkflow) {
		if (decided(state)) continue;
		const timer = after(state);
		if (timer) {
			delays[`${state} wait`] = ({ context }) =>
				Number(context.read[timer.seconds.row.name][timer.seconds.key]) * 1000;
		}
		machineStates[state] = {
			...(actors[`write ${state}`]
				? { invoke: { src: `write ${state}` } }
				: {}),
			on: Object.fromEntries(
				events(state).map(([event, to]) => [event, { target: to }]),
			),
			...(timer ? { after: { [`${state} wait`]: { target: timer.to } } } : {}),
		};
	}
	machineStates[INVALID] = { invoke: { src: INVALID } };

	// xstate types a machine by config written in the code, and this one is built at run time
	const logic = setup({
		schemas: {
			events: Object.fromEntries(
				[...eventFor.values()].map((event) => [event, z.object({})]),
			),
		},
		actors,
		delays,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any).createMachine({
		id: name,
		initial: first,
		context: ({ input }: { input: Record<string, unknown> }) => ({
			row: input,
			read: {},
		}),
		states: machineStates,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any);

	const machineObject = createMachineObject(name, logic, {
		journalRetention: { days: 30 },
		ingressPrivate: true,
	}) as unknown as restate.VirtualObjectDefinition<string, Calls>;

	// Writes a new row, in the status it has before its workflow starts. A row with its key already is
	// left as it is, so this is safe to repeat. A row that breaks one of the table's constraints, which
	// Postgres reports in SQLSTATE class 23, is turned away for good.
	const insertRow = async (values: Record<string, unknown>): Promise<void> => {
		try {
			await db
				.insert(table)
				.values({ ...values, [keyOf(status)]: outside })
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

	// Inputs have the types Hasura gives a table's mutations. A client writes every column but the status,
	// and may leave out a column with a default. Fields take the database's names.
	const insertable = createInsertSchema(table).omit({
		[keyOf(status)]: true,
		// drizzle-zod types the columns to leave out by name, and the status column's comes at run time
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any).shape as Record<string, z.ZodType>;
	const keyFor = Object.fromEntries(
		Object.keys(insertable).map((key) => [columns[key].name, key]),
	);
	const fields = (keys: string[]) =>
		Object.fromEntries(keys.map((key) => [columns[key].name, insertable[key]]));
	const Insert = z.object({
		object: z
			.object(fields(Object.keys(insertable)))
			.meta({ title: `${name}_insert_input` }),
	});
	const Update = z.object({
		pk_columns: z
			.object(fields([keyOf(primary)]))
			.meta({ title: `${name}_pk_columns_input` }),
		_set: z
			.object({
				[status.name]: z.enum(statuses).meta({
					title: (status as PgColumn & { enum: { enumName: string } }).enum
						.enumName,
				}),
			})
			.meta({ title: `${name}_set_input` }),
	});

	return {
		name,
		internals: [machineObject, ...turns],

		// Writes a row, then starts its machine. The row's key is the start's idempotency key, so the same
		// insert sent again starts nothing more. What happens next comes as the row's status.
		insert: {
			input: Insert,
			run: async (
				ctx: OperationContext,
				{ object }: z.infer<typeof Insert>,
			): Promise<void> => {
				const values = Object.fromEntries(
					Object.entries(object).map(([field, value]) => [
						keyFor[field],
						value,
					]),
				);
				const id = String(values[keyOf(primary)]);
				await ctx.run(`insert ${name}`, () => insertRow(values));
				await ctx
					.objectClient(machineObject, id)
					.create(values, restate.rpc.opts({ idempotencyKey: id }));
			},
		},

		// Sets a row's status, by sending its machine the event that moves it there. A status no event
		// moves to is turned away, and a row whose status has no such event ignores it.
		update: {
			input: Update,
			run: async (
				ctx: OperationContext,
				{ pk_columns, _set }: z.infer<typeof Update>,
			): Promise<void> => {
				const to = _set[status.name];
				const event =
					eventFor.get(to) ?? fail(`no event moves a ${name} row to ${to}`);
				await ctx
					.objectClient(machineObject, String(pk_columns[primary.name]))
					.send({ type: event });
			},
		},
	};
}
