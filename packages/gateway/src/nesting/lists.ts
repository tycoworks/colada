// Writes the SQL for a request that can have lists in its rows, at any depth, and takes the result's rows apart.
// Every list's rows are rows of their own in the result, stacked under the request's own.
import { Operation, PostgresType, type View } from "@tycoworks/colada-common";
import { eq, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { Relationship, Source } from "../config/types.ts";
import type { Arguments } from "../database/arguments.ts";
import { identifier, qualified } from "../database/columns.ts";
import type { Row, Statement } from "../database/connector.ts";
import { toSorts, wholeRows } from "../database/select.ts";
import {
	aliasedColumns,
	aliasOf,
	joinRelated,
	ROWS,
	selectWithoutLists,
	toAliasedFields,
	toJoins,
	type AliasedColumn,
} from "./joins.ts";
import type { Related, SelectionSet } from "./selection.ts";

// A field that gives a list. { positions { trades { id } } } has two, which are positions and trades. The one for
// trades covers every position's.
export interface List {
	// What its rows are called in the SQL, such as "__rows.trades"
	table: string;
	view: View;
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
	const own = { table: ROWS, view: source.view, args, selection };
	return [own, ...listsIn(own, ROWS, selection.related)];
}

// The holder is the list's own table, or one that's joined to it
function listsIn(list: List, holder: string, related: Related[]): List[] {
	return related.flatMap(({ name, relationship, args, selection }) => {
		const table = aliasOf(holder, name);
		if (!relationship.many) {
			return listsIn(list, table, selection.related);
		}
		const { view } = relationship.source;
		const parent = { list, holder, relationship };
		const found = { table, view, args, selection, parent };
		return [found, ...listsIn(found, table, selection.related)];
	});
}

// Whether the result has the rows of several lists. One list alone keeps to simpler SQL.
function isStacked(lists: Lists): boolean {
	return lists.length > 1;
}

// The result's rows are for unpackRows to take apart. A stacked one has its list's number, every list's columns, and
// its row number.
export function selectLists(lists: Lists, operation: Operation): Statement {
	if (!isStacked(lists)) {
		const [{ view, selection, args }] = lists;
		return selectWithoutLists(view, selection, args);
	}
	const tables = lists.map((list) =>
		new QueryBuilder().$with(list.table).as(rowsOf(list, operation)),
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
function rowsOf(list: List, operation: Operation) {
	const { table, view, args, selection, parent } = list;
	const selected = new QueryBuilder().select({
		...parentKeyFields(list),
		...toAliasedFields(columnsIn(list)),
		[ROW_NUMBER]: rowNumber(toSorts(view, table, args), operation).as(
			ROW_NUMBER,
		),
	});
	const rows = parent
		? selected
				.from(identifier(parent.list.table))
				.crossJoinLateral(
					wholeRows(view, args, parentCondition(view, parent)).as(table),
				)
				.$dynamic()
		: selected.from(wholeRows(view, args).as(table)).$dynamic();
	joinRelated(rows, toJoins(table, selection.related));
	return rows;
}

function parentKeyFields(list: List): Record<string, SQL.Aliased> {
	return Object.fromEntries(
		parentsOf(list)
			.map(keyAlias)
			.map((alias) => [alias, identifier(alias).as(alias)]),
	);
}

// Matches the view's rows with the row they're in
function parentCondition(
	view: View,
	{ list, holder, relationship }: Parent,
): SQL {
	const { column, relatedColumn } = relationship;
	return eq(
		qualified(view.name, relatedColumn),
		qualified(list.table, aliasOf(holder, column)),
	);
}

// A query needs it to keep the list's order. It's blank in a subscription, where a new row would renumber those
// after it, and send them all again.
function rowNumber(sorts: SQL[], operation: Operation): SQL {
	if (operation === Operation.Subscription) {
		return blank(PostgresType.Int8);
	}
	return sorts.length > 0
		? sql`row_number() over (order by ${sql.join(sorts, sql`, `)})`
		: sql`row_number() over ()`;
}

// A list's rows with every list's columns, which are null when the list doesn't have them
function stackedRows(list: List, number: number, columns: AliasedColumn[]) {
	const held = [
		...parentsOf(list).map(keyAlias),
		...columnsIn(list).map(({ alias }) => alias),
	];
	const values = columns.map(({ alias, type }) => {
		const value = held.includes(alias) ? identifier(alias) : blank(type);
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

function blank(type: PostgresType): SQL {
	return sql`cast(null as ${sql.raw(type)})`;
}

// The columns that a list selects, and then those of its related rows
function columnsIn({ table, selection }: List): AliasedColumn[] {
	return aliasedColumns([
		{ table, selection },
		...toJoins(table, selection.related),
	]);
}

// One of the result's rows, taken apart
export interface ListRow {
	list: List;
	// Those of the rows it's inside, from the request's own down, and then its own
	keys: unknown[];
	// Its columns', in the order they're selected, and then those of its related rows
	values: unknown[];
}

// The rows are what selectLists asks for with the same lists
export function unpackRows(lists: Lists, rows: Row[]): ListRow[] {
	// They find where each value is. One list alone has simpler names in its SQL, in the same order.
	const aliases = lists.flatMap(columnsIn).map(({ alias }) => alias);
	// A stacked row starts with its list's number
	const names = isStacked(lists) ? [LIST, ...aliases] : aliases;
	const keyIndexes = lists.map((list) =>
		[...parentsOf(list), list].map((one) => names.indexOf(keyAlias(one))),
	);
	return rows.map((row) => {
		const number = isStacked(lists) ? Number(row[0]) : 0;
		const indexes = keyIndexes[number];
		return {
			list: lists[number],
			keys: indexes.map((index) => row[index]),
			// Its own key is the first of them
			values: row.slice(indexes.at(-1)),
		};
	});
}

// The columns that tell the result's rows apart, by their names
export function keyColumns(lists: Lists): string[] {
	const [own] = lists;
	return isStacked(lists)
		? [LIST, ...lists.map(keyAlias)]
		: [own.view.key.name];
}

// The lists that a list is inside, from the request's own down
export function parentsOf({ parent }: List): List[] {
	return parent ? [...parentsOf(parent.list), parent.list] : [];
}

function keyAlias({ table, view }: List): string {
	return aliasOf(table, view.key.name);
}
