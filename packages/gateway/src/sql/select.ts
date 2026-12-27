// Writes the SQL for what a request selects from a source
import type { Column } from "@tycoworks/colada-common";
import { asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { GraphQLError } from "graphql";
import { Argument, Direction, type Arguments } from "../api/arguments.ts";
import type { Relationship, Source } from "../config/types.ts";
import type { Statement } from "../connector.ts";
import { columnOf, identifier, qualified, rank } from "./columns.ts";
import { toCondition } from "./filter.ts";

// What a request selects in each of a source's rows
export interface RowFields {
	columns: Column[];
	related: Related[];
}

// A related row, which goes under the relationship's name, and what the request selects in it
export interface Related {
	name: string;
	relationship: Relationship;
	fields: RowFields;
}

// A related row's view, joined to the table that holds the row it's related to
interface Join {
	table: string;
	holder: string;
	relationship: Relationship;
	columns: Column[];
}

// What a source's own rows are called when others are joined to them
const ROWS = "rows";

// How SQL writes each direction
const SORTS: Record<Direction, (column: SQL) => SQL> = {
	[Direction.Asc]: asc,
	[Direction.AscNullsFirst]: (column) => sql`${asc(column)} nulls first`,
	[Direction.AscNullsLast]: (column) => sql`${asc(column)} nulls last`,
	[Direction.Desc]: desc,
	[Direction.DescNullsFirst]: (column) => sql`${desc(column)} nulls first`,
	[Direction.DescNullsLast]: (column) => sql`${desc(column)} nulls last`,
};

// A row's values are its own columns', in order, and then those of each related row, which has its own first too
export function selectRows(
	source: Source,
	fields: RowFields,
	args: Arguments,
): Statement {
	const rows =
		fields.related.length > 0
			? joinedRows(source, fields, args)
			: ownRows(source, fields.columns, args);
	return rows.toSQL();
}

// The source's rows that the request asks for, with nothing joined to them
function ownRows(source: Source, columns: Column[], args: Arguments) {
	const where = args[Argument.Where];
	const rows = new QueryBuilder()
		.select(toFields(source.view, columns))
		.from(identifier(source.view))
		.where(where ? toCondition(source, where) : undefined)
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

// The same rows, each with its related rows. They're joined after the limit, so only the rows that are left get
// joined, and sorted again, since a join doesn't keep the order.
function joinedRows(source: Source, fields: RowFields, args: Arguments) {
	// The joins and the sort can need columns that aren't selected
	const rows = ownRows(source, [...source.columns.values()], args);
	const joins = toJoins(ROWS, fields.related);
	const joined = new QueryBuilder()
		.select({
			...toFields(ROWS, fields.columns),
			...toJoinedFields(joins),
		})
		.from(rows.as(ROWS))
		.orderBy(...toSorts(source, ROWS, args))
		.$dynamic();
	for (const { table, holder, relationship } of joins) {
		const { column, relatedColumn } = relationship;
		joined.leftJoin(
			sql`${identifier(relationship.source.view)} as ${identifier(table)}`,
			eq(qualified(table, relatedColumn), qualified(holder, column)),
		);
	}
	return joined;
}

// Every related row, at any depth, in the order they're selected. Each table has a name of its own, such as
// "rows.positions.limits", since one view can be joined more than once.
function toJoins(holder: string, related: Related[]): Join[] {
	return related.flatMap(({ name, relationship, fields }) => {
		const table = `${holder}.${name}`;
		return [
			{ table, holder, relationship, columns: fields.columns },
			...toJoins(table, fields.related),
		];
	});
}

function toFields(table: string, columns: Column[]): Record<string, SQL> {
	return Object.fromEntries(
		columns.map(({ name }) => [name, qualified(table, name)]),
	);
}

// Columns of different tables can share a name, so each one's table is in its name
function toJoinedFields(joins: Join[]): Record<string, SQL.Aliased> {
	return Object.fromEntries(
		joins.flatMap(({ table, columns }) =>
			columns.map((column) => {
				const name = `${table}.${column.name}`;
				return [name, qualified(table, column.name).as(name)];
			}),
		),
	);
}

function toSorts(source: Source, table: string, args: Arguments): SQL[] {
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
