// Reads a source's rows, with the related rows and lists nested in them, in one statement
import { Operation, type Connector } from "@tycoworks/colada-common";
import type { Source } from "../config/types.ts";
import { keyColumns, selectLists, toLists } from "./lists.ts";
import type { Selection } from "./selection.ts";
import { toObjects, toUpdates, type RowObject } from "./tree.ts";

// The source's rows, as they are now
export async function query(
	source: Source,
	selection: Selection,
	connector: Connector,
	signal?: AbortSignal,
): Promise<RowObject[]> {
	const lists = toLists(source, selection);
	const statement = selectLists(lists, Operation.Query);
	const rows = await connector.query(statement, signal);
	return toObjects(lists, rows);
}

// The source's rows, then every change to them, with the changes made at one time as one list of updates
export async function* subscribe(
	source: Source,
	selection: Selection,
	connector: Connector,
	signal?: AbortSignal,
): AsyncIterable<RowObject[]> {
	const lists = toLists(source, selection);
	const subscription = {
		statement: selectLists(lists, Operation.Subscription),
		key: keyColumns(lists),
		snapshot: true,
	};
	const batches = connector.subscribe(subscription, signal);
	for await (const { changes } of batches) {
		yield toUpdates(lists, changes);
	}
}
