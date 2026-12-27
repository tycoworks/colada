// Writes the SQL for what a request selects from a view
import type { Column, View } from "@tycoworks/colada-common";
import { and, asc, desc, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import {
	Direction,
	InvalidArgumentsError,
	type Arguments,
} from "./arguments.ts";
import { columnOf, identifier, qualified, rank } from "./columns.ts";
import type { Statement } from "./connector.ts";
import { toCondition } from "./filter.ts";

// How SQL writes each direction
const SORTS: Record<Direction, (column: SQL) => SQL> = {
	[Direction.Asc]: asc,
	[Direction.AscNullsFirst]: (column) => sql`${asc(column)} nulls first`,
	[Direction.AscNullsLast]: (column) => sql`${asc(column)} nulls last`,
	[Direction.Desc]: desc,
	[Direction.DescNullsFirst]: (column) => sql`${desc(column)} nulls first`,
	[Direction.DescNullsLast]: (column) => sql`${desc(column)} nulls last`,
};

// A row's values are the columns', in order
export function selectRows(
	view: View,
	columns: Column[],
	args: Arguments,
): Statement {
	return viewRows(view, columns, args).toSQL();
}

// The view's rows that the request asks for. They also match the caller's own condition, if it gives one.
function viewRows(view: View, columns: Column[], args: Arguments, match?: SQL) {
	const { where, limit, offset } = args;
	const rows = new QueryBuilder()
		.select(toFields(view.name, columns))
		.from(identifier(view.name))
		.where(and(match, where ? toCondition(view, where) : undefined))
		.orderBy(...toSorts(view, view.name, args))
		.$dynamic();
	refuseNegative({ limit, offset });
	if (limit !== undefined) {
		rows.limit(limit);
	}
	if (offset !== undefined) {
		rows.offset(offset);
	}
	return rows;
}

// The same rows with every column, since joins and sorts can need ones that aren't selected
export function wholeRows(view: View, args: Arguments, match?: SQL) {
	return viewRows(view, [...view.columns.values()], args, match);
}

export function toFields(
	table: string,
	columns: Column[],
): Record<string, SQL> {
	return Object.fromEntries(
		columns.map(({ name }) => [name, qualified(table, name)]),
	);
}

export function toSorts(view: View, table: string, args: Arguments): SQL[] {
	return args.sorts.map(({ column: name, direction }) => {
		const column = columnOf(view, name);
		return SORTS[direction](rank(column, qualified(table, name)));
	});
}

// Each is how many rows to give, or to skip, by its name. The database refuses a negative one too, but callers
// wouldn't see why.
function refuseNegative(counts: Record<string, number | undefined>): void {
	for (const [name, count] of Object.entries(counts)) {
		if (count !== undefined && count < 0) {
			throw new InvalidArgumentsError(`'${name}' can't be negative`);
		}
	}
}
