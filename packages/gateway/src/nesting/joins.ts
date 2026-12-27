// Writes the SQL for a request with related rows in its rows, which joins each one to the row it belongs to
import type { PostgresType, View } from "@tycoworks/colada-common";
import { eq, sql, type SQL } from "drizzle-orm";
import { QueryBuilder, type PgSelectQueryBuilder } from "drizzle-orm/pg-core";
import type { Relationship } from "../config/types.ts";
import { identifier, qualified } from "../database/columns.ts";
import type { Arguments } from "../database/arguments.ts";
import type { Statement } from "../database/connector.ts";
import {
	selectRows,
	toFields,
	toSorts,
	wholeRows,
} from "../database/select.ts";
import type { Related, SelectionSet } from "./selection.ts";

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

// For a request with no lists in it. A row's values are its own columns', in order, and then those of each
// related row, which has its own first too.
export function selectWithoutLists(
	view: View,
	selection: SelectionSet,
	args: Arguments,
): Statement {
	return selection.related.length > 0
		? joinedRows(view, selection, args).toSQL()
		: selectRows(view, selection.columns, args);
}

// The view's rows, each with its related rows. They're joined after the limit, so only the rows that are left get
// joined, and sorted again, since a join doesn't keep the order.
function joinedRows(view: View, selection: SelectionSet, args: Arguments) {
	const joins = toJoins(ROWS, selection.related);
	const joined = new QueryBuilder()
		.select({
			...toFields(ROWS, selection.columns),
			...toAliasedFields(aliasedColumns(joins)),
		})
		.from(wholeRows(view, args).as(ROWS))
		.orderBy(...toSorts(view, ROWS, args))
		.$dynamic();
	joinRelated(joined, joins);
	return joined;
}

export function joinRelated(rows: PgSelectQueryBuilder, joins: Join[]): void {
	for (const { table, holder, relationship } of joins) {
		const { source, column, relatedColumn } = relationship;
		rows.leftJoin(
			sql`${identifier(source.view.name)} as ${identifier(table)}`,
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
