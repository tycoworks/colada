// A workflow, as an app writes it: a table's status column, with each status listing where a row can go
// next, and when. check() finds its mistakes as the app's files load, and the core builds a machine from
// it when the server starts.
import { getColumns, getColumnTable, getTableName } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Value } from "./sources.ts";

// A move to another status, taken if its value holds, or always with no when
export interface Move<S> {
	to: S;
	when?: Value<boolean>;
}

// A move once a number of seconds, read from a view, is up
export interface After<S> {
	seconds: Value<number>;
	to: S;
}

// What a status does. A list of moves is decided as soon as the row enters it: the first that holds is
// taken. Otherwise a status has events, each named for what a client does and giving the status it
// moves to, and a timer.
export type State<S> =
	Move<S>[] | ({ after?: After<S> } & Record<string, S | After<S> | undefined>);

// A row starts in the first status listed. failed is the status a row gets when a move fails for good,
// such as one whose view has no row for it.
export interface Workflow<S extends string = string> {
	status: PgColumn & { _: { data: S } };
	states: Partial<Record<S, State<S>>>;
	failed: S;
}

// A workflow's parts, which the core builds its machine from. A mistake in the workflow throws.
export function check<S extends string>({ status, states }: Workflow<S>) {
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

	// Each status decided by its moves, and the view its moves read. A view is read from one status only,
	// since its turns are named after it.
	const read = new Set<string>();
	const decisions = listed.filter(decided).map((state) => {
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
		if (read.has(row.name))
			throw new Error(`only one status can read ${row.name}`);
		read.add(row.name);
		return { state, moves, row };
	});

	// The event that moves a row to each status, for a client that sets the status
	const eventFor = new Map<S, string>();
	for (const [event, to] of listed.flatMap(events)) {
		if (eventFor.has(to) && eventFor.get(to) !== event)
			throw new Error(`two events move a ${name} row to ${to}`);
		eventFor.set(to, event);
	}

	return {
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
		outside: outside[0],
		from,
		unfinished,
		decisions,
		eventFor,
	};
}
