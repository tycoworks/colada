// Turns the rows that a statement gives into objects, by the columns' names, with related rows and lists inside
import type { Row } from "../connector.ts";
import {
	isStacked,
	keyAlias,
	parentKeyAliases,
	stackedAliases,
	type Lists,
} from "../sql/lists.ts";
import { aliasOf, ROWS, type SelectionSet } from "../sql/select.ts";

type RowObject = Record<string, unknown>;

// The rows are the ones that selectLists asks for with the same lists
export function toObjects(lists: Lists, rows: Row[]): RowObject[] {
	const [{ selection }] = lists;
	return isStacked(lists)
		? toTree(lists, rows)
		: rows.map((row) => toObject(ROWS, selection, row.values(), () => []));
}

// Starts with the deepest lists, so that each row finds what's inside it already made
function toTree(lists: Lists, rows: Row[]): RowObject[] {
	const aliases = stackedAliases(lists);
	const rowsByList = Map.groupBy(rows, ([number]) => number);
	const objects = new Map<string, RowObject[]>();
	for (const [number, list] of [...lists.entries()].toReversed()) {
		const { table, selection } = list;
		const parentKeys = parentKeyAliases(list).map((key) =>
			aliases.indexOf(key),
		);
		// A list's key is the first of its values
		const key = aliases.indexOf(keyAlias(list));
		const siblings = Map.groupBy(rowsByList.get(number) ?? [], (row) =>
			siblingsId(table, parentKeys, row),
		);
		for (const [id, rows] of siblings) {
			const toRowObject = (row: Row) =>
				toObject(
					table,
					selection,
					row.values().drop(key),
					(inner) =>
						objects.get(siblingsId(inner, [...parentKeys, key], row)) ?? [],
				);
			objects.set(id, rows.map(toRowObject));
		}
	}
	return objects.get(siblingsId(ROWS, [], [])) ?? [];
}

// Tells one row's part of a list from another's, such as one position's trades, by the keys of the rows it's in
function siblingsId(table: string, parentKeys: number[], row: Row): string {
	return JSON.stringify([table, ...parentKeys.map((key) => row[key])]);
}

// Takes the values in the order that the statement gives them. The table is what the row is called in the SQL.
function toObject(
	table: string,
	{ columns, related }: SelectionSet,
	values: IteratorObject<unknown>,
	listIn: (table: string) => RowObject[],
): RowObject {
	const object: RowObject = Object.fromEntries(
		columns.map(({ name }) => [name, values.next().value]),
	);
	for (const { name, relationship, selection } of related) {
		const inner = aliasOf(table, name);
		if (relationship.many) {
			object[name] = listIn(inner);
			continue;
		}
		const relatedRow = toObject(inner, selection, values, listIn);
		// Every row has a key, so no key means that none matched
		const key = relatedRow[relationship.source.key.name];
		object[name] = key === null ? null : relatedRow;
	}
	return object;
}
