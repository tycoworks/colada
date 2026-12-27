// Writes the SQL for what a request selects from a source
import type { Column, PostgresType } from "@tycoworks/colada-common";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { QueryBuilder, type PgSelectQueryBuilder } from "drizzle-orm/pg-core";
import { GraphQLError } from "graphql";
import { Argument, Direction, type Arguments } from "../api/arguments.ts";
import type { Relationship, Source } from "../config/types.ts";
import type { Statement } from "../connector.ts";
import { columnOf, identifier, qualified, rank } from "./columns.ts";
import { toCondition } from "./filter.ts";

// What a request selects in each of a source's rows
export interface SelectionSet {
	columns: Column[];
	related: Related[];
}

// A related row or list, which goes under the relationship's name, and what the request selects in it
export interface Related {
	name: string;
	relationship: Relationship;
	// Only a list has any
	args: Arguments;
	selection: SelectionSet;
}

// A related row's view, joined to the table that holds the row it's related to
interface Join {
	table: string;
	holder: string;
	relationship: Relationship;
	selection: SelectionSet;
}

// A selected column of any table in the SQL, with what it's called in the result
export interface AliasedColumn {
	alias: string;
	value: SQL;
	type: PostgresType;
}

// What the request's own rows are called when there's more to the statement. A view's name would hide the view.
export const ROWS = "__rows";

// How SQL writes each direction
const SORTS: Record<Direction, (column: SQL) => SQL> = {
	[Direction.Asc]: asc,
	[Direction.AscNullsFirst]: (column) => sql`${asc(column)} nulls first`,
	[Direction.AscNullsLast]: (column) => sql`${asc(column)} nulls last`,
	[Direction.Desc]: desc,
	[Direction.DescNullsFirst]: (column) => sql`${desc(column)} nulls first`,
	[Direction.DescNullsLast]: (column) => sql`${desc(column)} nulls last`,
};

// For a request with no lists in it. A row's values are its own columns', in order, and then those of each
// related row, which has its own first too.
export function selectRows(
	source: Source,
	selection: SelectionSet,
	args: Arguments,
): Statement {
	const rows =
		selection.related.length > 0
			? joinedRows(source, selection, args)
			: sourceRows(source, selection.columns, args);
	return rows.toSQL();
}

// The source's rows that the request asks for, with nothing joined to them. A list's also match the row they're
// inside.
function sourceRows(
	source: Source,
	columns: Column[],
	args: Arguments,
	match?: SQL,
) {
	const where = args[Argument.Where];
	const rows = new QueryBuilder()
		.select(toFields(source.view, columns))
		.from(identifier(source.view))
		.where(and(match, where ? toCondition(source, where) : undefined))
		.orderBy(...toSorts(source, source.view, args))
		.$dynamic();
	const limit = countOf(Argument.Limit, args);
	if (limit !== undefined) {
		rows.limit(limit);
	}
	const offset = countOf(Argument.Offset, args);
	if (offset !== undefined) {
		rows.offset(offset);
	}
	return rows;
}

// The same rows with every column, since joins and sorts can need ones that aren't selected
export function wholeRows(source: Source, args: Arguments, match?: SQL) {
	return sourceRows(source, [...source.columns.values()], args, match);
}

// The same rows, each with its related rows. They're joined after the limit, so only the rows that are left get
// joined, and sorted again, since a join doesn't keep the order.
function joinedRows(source: Source, selection: SelectionSet, args: Arguments) {
	const joins = toJoins(ROWS, selection.related);
	const joined = new QueryBuilder()
		.select({
			...toFields(ROWS, selection.columns),
			...toAliasedFields(aliasedColumns(joins)),
		})
		.from(wholeRows(source, args).as(ROWS))
		.orderBy(...toSorts(source, ROWS, args))
		.$dynamic();
	joinRelated(joined, joins);
	return joined;
}

export function joinRelated(rows: PgSelectQueryBuilder, joins: Join[]): void {
	for (const { table, holder, relationship } of joins) {
		const { source, column, relatedColumn } = relationship;
		rows.leftJoin(
			sql`${identifier(source.view)} as ${identifier(table)}`,
			eq(qualified(table, relatedColumn), qualified(holder, column)),
		);
	}
}

// Every related row, at any depth, in the order they're selected. Each table has a name of its own, such as
// "__rows.positions.limits", since one view can be joined more than once.
export function toJoins(holder: string, related: Related[]): Join[] {
	return related
		.filter(({ relationship }) => !relationship.many)
		.flatMap(({ name, relationship, selection }) => {
			const table = aliasOf(holder, name);
			return [
				{ table, holder, relationship, selection },
				...toJoins(table, selection.related),
			];
		});
}

function toFields(table: string, columns: Column[]): Record<string, SQL> {
	return Object.fromEntries(
		columns.map(({ name }) => [name, qualified(table, name)]),
	);
}

export function toAliasedFields(
	columns: AliasedColumn[],
): Record<string, SQL.Aliased> {
	return Object.fromEntries(
		columns.map(({ alias, value }) => [alias, value.as(alias)]),
	);
}

export function aliasedColumns(
	tables: { table: string; selection: SelectionSet }[],
): AliasedColumn[] {
	return tables.flatMap(({ table, selection }) =>
		selection.columns.map(({ name, type }) => ({
			alias: aliasOf(table, name),
			value: qualified(table, name),
			type,
		})),
	);
}

// What a table's column, or a table inside it, is called in the SQL. Different tables can share a column's name.
export function aliasOf(table: string, name: string): string {
	return `${table}.${name}`;
}

export function toSorts(source: Source, table: string, args: Arguments): SQL[] {
	const sorts = args[Argument.OrderBy] ?? [];
	return sorts
		.flatMap((sort) => Object.entries(sort))
		.map(([name, direction]) => {
			const column = columnOf(source, name);
			return SORTS[direction](rank(column, qualified(table, name)));
		});
}

// How many rows to give, or to skip. The database refuses a negative one too, but clients wouldn't see why.
function countOf(
	argument: typeof Argument.Limit | typeof Argument.Offset,
	args: Arguments,
): number | undefined {
	const count = args[argument] ?? undefined;
	if (count !== undefined && count < 0) {
		throw new GraphQLError(`'${argument}' can't be negative`);
	}
	return count;
}
