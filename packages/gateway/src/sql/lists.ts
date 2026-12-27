// Writes the SQL for a request that can have lists in its rows, at any depth. Every list's rows are rows of their
// own in the result, stacked under the request's own.
import { eq, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { Arguments } from "../api/arguments.ts";
import type { Relationship, Source } from "../config/types.ts";
import type { Statement } from "../connector.ts";
import { identifier, qualified } from "./columns.ts";
import {
	aliasedColumns,
	aliasOf,
	joinRelated,
	ROWS,
	selectRows,
	toAliasedFields,
	toJoins,
	toSorts,
	wholeRows,
	type AliasedColumn,
	type Related,
	type SelectionSet,
} from "./select.ts";

// A field that gives a list. { positions { trades { id } } } has two, which are positions and trades. The one for
// trades covers every position's.
interface List {
	// What its rows are called in the SQL, such as "__rows.trades"
	table: string;
	source: Source;
	args: Arguments;
	selection: SelectionSet;
	// The request's own list has none
	parent?: Parent;
}

// What a list is in, which is another list's row or a row that's related to it
interface Parent {
	list: List;
	// The table that has the row
	holder: string;
	relationship: Relationship;
}

// The request's own list is first, and each other one comes after the list it's in
export type Lists = [List, ...List[]];

// What the statement adds to a row, which is its list's number and SQL's row_number, from the list's order
const LIST = "__list";
const ROW_NUMBER = "__row_number";
// What every list's rows are called together
const STACKED = "__stacked";

export function toLists(
	source: Source,
	selection: SelectionSet,
	args: Arguments,
): Lists {
	const own = { table: ROWS, source, args, selection };
	return [own, ...listsIn(own, ROWS, selection.related)];
}

// The holder is the list's own table, or one that's joined to it
function listsIn(list: List, holder: string, related: Related[]): List[] {
	return related.flatMap(({ name, relationship, args, selection }) => {
		const table = aliasOf(holder, name);
		if (!relationship.many) {
			return listsIn(list, table, selection.related);
		}
		const { source } = relationship;
		const parent = { list, holder, relationship };
		const found = { table, source, args, selection, parent };
		return [found, ...listsIn(found, table, selection.related)];
	});
}

// Whether the result has the rows of several lists. One list alone keeps to simpler SQL.
export function isStacked(lists: Lists): boolean {
	return lists.length > 1;
}

// A stacked row has a value for each of stackedAliases, and then its row number
export function selectLists(lists: Lists): Statement {
	if (!isStacked(lists)) {
		const [{ source, selection, args }] = lists;
		return selectRows(source, selection, args);
	}
	const tables = lists.map((list) =>
		new QueryBuilder().$with(list.table).as(rowsOf(list)),
	);
	const columns = lists.flatMap(columnsIn);
	const stacked = lists
		.map((list, number) => stackedRows(list, number, columns))
		.reduce((rows, more) => rows.unionAll(more));
	return new QueryBuilder()
		.with(...tables)
		.select()
		.from(stacked.as(STACKED))
		.orderBy(identifier(ROW_NUMBER))
		.toSQL();
}

// A list's rows, read for each row of the list it's in. Each has its related rows, and the keys of the rows
// it's inside.
function rowsOf(list: List) {
	const { table, source, args, selection, parent } = list;
	const selected = new QueryBuilder().select({
		...parentKeyFields(list),
		...toAliasedFields(columnsIn(list)),
		[ROW_NUMBER]: rowNumber(toSorts(source, table, args)).as(ROW_NUMBER),
	});
	const rows = parent
		? selected
				.from(identifier(parent.list.table))
				.crossJoinLateral(
					wholeRows(source, args, parentCondition(source, parent)).as(table),
				)
				.$dynamic()
		: selected.from(wholeRows(source, args).as(table)).$dynamic();
	joinRelated(rows, toJoins(table, selection.related));
	return rows;
}

function parentKeyFields(list: List): Record<string, SQL.Aliased> {
	return Object.fromEntries(
		parentKeyAliases(list).map((alias) => [alias, identifier(alias).as(alias)]),
	);
}

// Matches the source's rows with the row they're in
function parentCondition(
	source: Source,
	{ list, holder, relationship }: Parent,
): SQL {
	const { column, relatedColumn } = relationship;
	return eq(
		qualified(source.view, relatedColumn),
		qualified(list.table, aliasOf(holder, column)),
	);
}

function rowNumber(sorts: SQL[]): SQL {
	return sorts.length > 0
		? sql`row_number() over (order by ${sql.join(sorts, sql`, `)})`
		: sql`row_number() over ()`;
}

// A list's rows with every list's columns, which are null when the list doesn't have them
function stackedRows(list: List, number: number, columns: AliasedColumn[]) {
	const held = [
		...parentKeyAliases(list),
		...columnsIn(list).map(({ alias }) => alias),
	];
	const values = columns.map(({ alias, type }) => {
		const value = held.includes(alias)
			? identifier(alias)
			: sql`cast(null as ${sql.raw(type)})`;
		return [alias, value.as(alias)];
	});
	return new QueryBuilder()
		.select({
			[LIST]: sql.raw(String(number)).as(LIST),
			...Object.fromEntries(values),
			[ROW_NUMBER]: identifier(ROW_NUMBER).as(ROW_NUMBER),
		})
		.from(identifier(list.table))
		.$dynamic();
}

// The columns that a list selects, and then those of its related rows
function columnsIn({ table, selection }: List): AliasedColumn[] {
	return aliasedColumns([
		{ table, selection },
		...toJoins(table, selection.related),
	]);
}

// What a stacked row's values are called, in order. The first is its list's number.
export function stackedAliases(lists: Lists): string[] {
	return [LIST, ...lists.flatMap(columnsIn).map(({ alias }) => alias)];
}

// The keys of the rows that a list's rows are inside, from the request's own down
export function parentKeyAliases({ parent }: List): string[] {
	return parent
		? [...parentKeyAliases(parent.list), keyAlias(parent.list)]
		: [];
}

export function keyAlias({ table, source }: List): string {
	return aliasOf(table, source.key.name);
}
