// A workflow: a table's status column, with each status listing where a row can go next, and when.
// The SDK builds an xstate machine from it, which the core runs for each row. Each status the machine
// enters is written to the row. Clients insert a row, and set its status, through operations the SDK
// builds too, once the app serves them.
import {
	and,
	eq,
	getColumns,
	getColumnTable,
	getTableName,
	inArray,
} from "drizzle-orm";
import { toSnakeCase } from "drizzle-orm/casing";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-orm/zod";
import { setup } from "xstate";
import { z } from "zod";
import {
	fail,
	machine,
	record,
	task,
	turn,
	views,
	type Machine,
	type OperationContext,
	type Row,
	type Value,
} from "../core/index.ts";

// The machine's state once a row's move fails for good. It isn't a status: the row gets the workflow's
// failed status.
const INVALID = "Invalid";

// A move to another status, taken if its value holds, or always with no when
interface Move<S> {
	to: S;
	when?: Value<boolean>;
}

// A move once a number of seconds, read from a view, is up
interface After<S> {
	seconds: Value<number>;
	to: S;
}

// What a status does. A list of moves is decided as soon as the row enters it: the first that holds is
// taken. Otherwise a status has events, each named for what a client does and giving the status it
// moves to, and a timer.
type State<S> =
	Move<S>[] | ({ after?: After<S> } & Record<string, S | After<S> | undefined>);

// What a row decided in a turn moves to, and the view's row it read, which the machine keeps
interface Decided<S> {
	to: S;
	read: Record<string, unknown>;
}

// What a client can do, and its input
interface Handler {
	input: z.ZodObject;
	// Each handler's run takes its own input type, which only any lets one type hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	run: (ctx: OperationContext, input: any) => Promise<void>;
}

// A workflow, as workflow() gives it: the machine its rows run, and what clients can do to them
export interface Workflow {
	machine: Machine;
	insert: Handler;
	update: Handler;
}

// True where the value is false
export function not(value: Value<boolean>): Value<boolean> {
	return { ...value, negated: !value.negated };
}

// A row starts in the first status listed. failed is the status a row gets when a move fails for good,
// such as one whose view has no row for it.
export function workflow<S extends string>(
	status: PgColumn & { _: { data: S } },
	states: Partial<Record<S, State<S>>>,
	options: { failed: S },
): Workflow {
	const table = getColumnTable<PgTable>(status);
	const name = getTableName(table);
	const columns = getColumns(table);
	const keyOf = (column: PgColumn) => {
		const key = Object.keys(columns).find((key) => columns[key] === column);
		if (!key) throw new Error(`${column.name} isn't a column of ${name}`);
		return key;
	};
	const primary = Object.values(columns).find((column) => column.primary);
	if (!primary) throw new Error(`${name} has no primary key`);

	const listed = Object.keys(states) as S[];
	const first = listed[0];
	const decided = (state: S) => Array.isArray(states[state]);
	const events = (state: S) =>
		Object.entries(states[state] ?? {}).filter(([key]) => key !== "after") as [
			string,
			S,
		][];
	const after = (state: S) =>
		decided(state)
			? undefined
			: (states[state] as { after?: After<S> } | undefined)?.after;
	const targets = (state: S): S[] => {
		if (decided(state))
			return (states[state] as Move<S>[]).map((move) => move.to);
		const timer = after(state);
		return [...events(state).map(([, to]) => to), ...(timer ? [timer.to] : [])];
	};

	const statuses = (status as unknown as { enumValues: S[] }).enumValues;
	const inWorkflow = new Set([...listed, ...listed.flatMap(targets)]);
	const ends = [...inWorkflow].filter((state) => targets(state).length === 0);
	// The status a new row has before its workflow starts, such as a request's
	const outside = statuses.filter((status) => !inWorkflow.has(status));
	if (outside.length !== 1)
		throw new Error(
			`a new ${name} row needs one status outside its workflow, not ${outside.length}`,
		);
	// The statuses a row moves to a status from, other than by a decision, which writes its own move:
	// the statuses whose event or timer leads there, and, for the first, a new row's
	const from = (to: S): S[] => [
		...(to === first ? outside : []),
		...listed.filter((state) => !decided(state) && targets(state).includes(to)),
	];
	// The statuses a failed row can be in, which it leaves for the failed status
	const unfinished = statuses.filter((status) => !ends.includes(status));

	// Moves a row to a status, from any of the statuses given. A row in any other status is left as it is,
	// so this is safe to repeat.
	const write = async (id: string, to: S, from: S[]): Promise<void> => {
		await record
			.update(table)
			.set({ [keyOf(status)]: to })
			.where(and(eq(primary, id), inArray(status, from)));
	};

	const statusOf = async (id: string): Promise<S | undefined> => {
		const row = (
			await record.select({ status }).from(table).where(eq(primary, id))
		).at(0);
		return row?.status as S | undefined;
	};

	// The view's row for a row of the table. The read waits until the view has every write to the record
	// before it, so it counts the row in the status it has just entered.
	async function read(
		row: Row,
		values: Record<string, unknown>,
	): Promise<Record<string, unknown> | undefined> {
		const [read] = await views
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
	const turns: { object: Machine["internals"][number] }[] = [];
	const turnNames = new Set<string>();
	// Each actor has its own types, which only any lets one record hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const actors: Record<string, any> = {};
	for (const state of listed.filter(decided)) {
		const moves = states[state] as Move<S>[];
		const rows = [
			...new Set(moves.flatMap((move) => (move.when ? [move.when.row] : []))),
		];
		const names = new Set(rows.map((row) => row.name));
		if (names.size !== 1)
			throw new Error(
				`${name}'s moves from ${state} must read one view, not ${names.size}`,
			);
		const row = rows[0];
		if (turnNames.has(row.name))
			throw new Error(`only one status can read ${row.name}`);
		turnNames.add(row.name);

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
				step(`write ${options.failed}`, () =>
					write(String(values[keyOf(primary)]), options.failed, unfinished),
				),
		});
		turns.push(decide);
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
	actors[INVALID] = task(`write ${options.failed}`, (id) =>
		write(id, options.failed, unfinished),
	);

	// The event that moves a row to each status, for a client that sets the status
	const eventFor = new Map<S, string>();
	for (const [event, to] of listed.flatMap(events)) {
		if (eventFor.has(to) && eventFor.get(to) !== event)
			throw new Error(`two events move a ${name} row to ${to}`);
		eventFor.set(to, event);
	}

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

	// A new row is written in the status it has before its workflow starts
	const rows = machine(table, logic, {
		inserted: { [keyOf(status)]: outside[0] },
		turns,
	});

	// What a client may do: insert a row, which starts its workflow, and set a row's status, which sends
	// the event that moves it there. Neither is exposed until the app serves it, under a name it gives.
	// Inputs have the types Hasura gives a table's mutations. A client writes every column but the
	// status, and may leave out a column with a default. Fields take the database's names.
	const insertable = createInsertSchema(table).omit({
		[keyOf(status)]: true,
		// drizzle-zod types the columns to leave out by name, and the status column's comes at run time
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any).shape as Record<string, z.ZodType>;
	const keyFor = Object.fromEntries(
		Object.keys(insertable).map((key) => [toSnakeCase(key), key]),
	);
	const fields = (keys: string[]) =>
		Object.fromEntries(keys.map((key) => [toSnakeCase(key), insertable[key]]));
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
				[toSnakeCase(keyOf(status))]: z.enum(statuses).meta({
					title: (status as PgColumn & { enum: { enumName: string } }).enum
						.enumName,
				}),
			})
			.meta({ title: `${name}_set_input` }),
	});

	return {
		machine: rows,

		// Writes a row, then starts its workflow. What happens next comes as the row's status.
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
				await rows.insert(ctx, values);
			},
		},

		// Sets a row's status, by sending its workflow the event that moves it there. A status no event
		// moves to is turned away, and a row whose status has no such event ignores it.
		update: {
			input: Update,
			run: async (
				ctx: OperationContext,
				{ pk_columns, _set }: z.infer<typeof Update>,
			): Promise<void> => {
				const to = _set[toSnakeCase(keyOf(status))];
				const event =
					eventFor.get(to) ?? fail(`no event moves a ${name} row to ${to}`);
				await rows.send(
					ctx,
					String(pk_columns[toSnakeCase(keyOf(primary))]),
					event,
				);
			},
		},
	};
}
