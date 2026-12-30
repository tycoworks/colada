// Turns the rows that a statement gives into nested ones, with each list's rows inside the rows they belong to
import type { Changes, RowValues } from "@tycoworks/colada-common";
import { aliasOf, ROWS } from "./joins.ts";
import {
	parentsOf,
	unpackRows,
	type List,
	type ListRow,
	type Lists,
} from "./lists.ts";
import type { Selection } from "./selection.ts";

// The fields of an update, which is one row's change
export const UpdateField = {
	Operation: "operation",
	Key: "key",
	Data: "data",
} as const;

export const RowOperation = {
	Insert: "INSERT",
	Update: "UPDATE",
	Delete: "DELETE",
} as const;
export type RowOperation = (typeof RowOperation)[keyof typeof RowOperation];

export type RowObject = Record<string, unknown>;

interface Change {
	list: List;
	keys: unknown[];
	// None when only its lists changed
	values: unknown[];
	operation: RowOperation;
	hasData: boolean;
}

// A query's rows, by their columns' names
export function toObjects(lists: Lists, rows: RowValues[]): RowObject[] {
	return nest(unpackRows(lists, rows), (_row, object) => object);
}

// A subscription's changes, with an update for each row that changed or has a change in its lists
export function toUpdates(
	lists: Lists,
	{ inserts, updates, deletes }: Changes<RowValues>,
): RowObject[] {
	const updated = updates.map(({ row }) => row);
	const toChanges = (
		rows: RowValues[],
		operation: RowOperation,
		hasData: boolean,
	) => unpackRows(lists, rows).map((row) => ({ ...row, operation, hasData }));
	const changes = [
		...toChanges(inserts, RowOperation.Insert, true),
		...toChanges(updated, RowOperation.Update, true),
		...toChanges(deletes, RowOperation.Delete, false),
	];
	return nest(withParents(changes), toUpdate);
}

// Adds an update for each row that has a change in its lists and none of its own
function withParents(changes: Change[]): Change[] {
	// The last change for each row stays, which is its own if it has one
	const byRow = new Map(
		[...changes.flatMap(parentUpdates), ...changes].map((change) => [
			idOf(change.list.table, change.keys),
			change,
		]),
	);
	return [...byRow.values()];
}

// One for each row that the changed row is inside
function parentUpdates({ list, keys }: Change): Change[] {
	return parentsOf(list).map((parent, depth) => ({
		list: parent,
		keys: keys.slice(0, depth + 1),
		values: [],
		operation: RowOperation.Update,
		hasData: false,
	}));
}

// Makes an object of each row, and puts it in the list it belongs to. A row can come before or after the ones
// inside it, since whichever is first starts the list.
function nest<Found extends ListRow>(
	rows: Found[],
	toResult: (row: Found, object: RowObject) => RowObject,
): RowObject[] {
	const objects = new Map<string, RowObject[]>();
	const listAt = (table: string, parentKeys: unknown[]) =>
		objects.getOrInsert(idOf(table, parentKeys), []);
	for (const row of rows) {
		const { list, keys, values } = row;
		const object = toObject(
			list.table,
			list.selection,
			values.values(),
			(table) => listAt(table, keys),
		);
		listAt(list.table, keys.slice(0, -1)).push(toResult(row, object));
	}
	return listAt(ROWS, []);
}

// Names a row by its list's table and its keys, or a list by its table and the keys of the row it's in
function idOf(table: string, keys: unknown[]): string {
	return JSON.stringify([table, ...keys]);
}

function toUpdate(
	{ keys, operation, hasData }: Change,
	object: RowObject,
): RowObject {
	return {
		// The row's lists go beside its data. Its columns come along, but an update has no fields for them.
		...object,
		[UpdateField.Operation]: operation,
		[UpdateField.Key]: keys.at(-1),
		[UpdateField.Data]: hasData ? object : null,
	};
}

// Takes the values in the order that the statement gives them. The table is what the row is called in the SQL.
function toObject(
	table: string,
	{ columns, related }: Selection,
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
		const key = relatedRow[relationship.source.view.key.name];
		object[name] = key === null ? null : relatedRow;
	}
	return object;
}
