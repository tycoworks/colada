// Writes the SQL for what a caller selects from a view
import type { OrderBy, Selection } from "@tycoworks/colada-protocol";
import { Direction, type View } from "@tycoworks/colada-common";
import { asc, desc, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { InvalidRequestError } from "../database/types.ts";
import { columnOf, identifier, rank } from "./columns.ts";
import { toCondition } from "./filter.ts";

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	params: unknown[];
}

const DIRECTIONS = Object.values(Direction);

// How SQL writes each direction
const SORTS: Record<Direction, (column: SQL) => SQL> = {
	[Direction.Asc]: asc,
	[Direction.AscNullsFirst]: (column) => sql`${asc(column)} nulls first`,
	[Direction.AscNullsLast]: (column) => sql`${asc(column)} nulls last`,
	[Direction.Desc]: desc,
	[Direction.DescNullsFirst]: (column) => sql`${desc(column)} nulls first`,
	[Direction.DescNullsLast]: (column) => sql`${desc(column)} nulls last`,
};

// Each row's values are in the order the columns were asked for
export function selectRows(view: View, selection: Selection): Statement {
	const { columns, where, orderBy, limit, offset } = selection;
	const rows = new QueryBuilder()
		.select(toFields(view, columns))
		.from(identifier(view.name))
		.where(where && toCondition(view, where))
		.orderBy(...orderBy.map((sort) => toSort(view, sort)))
		.$dynamic();
	if (limit !== undefined) {
		refuseNegative("limit", limit);
		rows.limit(limit);
	}
	if (offset !== undefined) {
		refuseNegative("offset", offset);
		rows.offset(offset);
	}
	return rows.toSQL();
}

// Where the view's key is among the selected columns
export function placeOfKey(
	{ name, key }: View,
	{ columns }: Selection,
): number {
	const place = columns.indexOf(key.name);
	if (place === -1) {
		throw new InvalidRequestError(
			`A subscription to '${name}' has to select its key, '${key.name}'`,
		);
	}
	return place;
}

// Drizzle wants a name for each field, and its place is one that no two share
function toFields(view: View, columns: string[]): Record<number, SQL> {
	if (columns.length === 0) {
		throw new InvalidRequestError("A selection needs at least one column");
	}
	return Object.fromEntries(
		columns.map((name, place) => [
			place,
			identifier(columnOf(view, name).name),
		]),
	);
}

function toSort(view: View, { column: name, direction: given }: OrderBy): SQL {
	const direction = DIRECTIONS.find((known) => known === given);
	if (direction === undefined) {
		throw new InvalidRequestError(
			`'${given}' isn't a way to sort. It can be ${DIRECTIONS.join(", ")}`,
		);
	}
	const column = columnOf(view, name);
	return SORTS[direction](rank(column, identifier(column.name)));
}

// Drizzle would leave out a negative limit, and so give every row
function refuseNegative(name: string, count: number): void {
	if (count < 0) {
		throw new InvalidRequestError(`'${name}' can't be negative`);
	}
}
