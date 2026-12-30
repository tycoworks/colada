// Turns the rows a database adds and removes into the batches that a subscription sends
import {
	InvalidStatementError,
	type Batch,
	type Row,
	type Update,
} from "./types.ts";

// The rows added and removed at one timestamp, once there can be no more. Each database's own code gives these in order.
// The first is where the subscription starts, with its rows if they're wanted. While nothing changes there's still one
// with no rows every second or so, since that's what a heartbeat is made from.
export interface Timestamp {
	timestamp: bigint;
	// What the statement selects, by name
	columns: string[];
	added: Row[];
	removed: Row[];
}

// The first batch is the rows the subscription starts with, and says whether it's one that started again. The key is the
// columns that identify a row, by name. A heartbeat is an empty batch, sent when the last batch is heartbeatMs old, if
// that's given.
export async function* toBatches(
	timestamps: AsyncIterable<Timestamp>,
	key: string[],
	restarted: boolean,
	heartbeatMs?: number,
): AsyncGenerator<Batch> {
	let first = true;
	let lastSent = 0n;
	for await (const { timestamp, columns, added, removed } of timestamps) {
		const hasRows = added.length + removed.length > 0;
		const heartbeatDue =
			heartbeatMs !== undefined && timestamp - lastSent >= heartbeatMs;
		// The first is sent even when it's empty, so the caller knows there are no rows yet
		if (first || hasRows || heartbeatDue) {
			yield {
				timestamp,
				restarted: first && restarted,
				...toChanges(byKey(added, key, columns), byKey(removed, key, columns)),
			};
			lastSent = timestamp;
		}
		first = false;
	}
}

// A changed row is the old one removed and the new one added, and the key pairs them
function toChanges(added: Map<string, Row>, removed: Map<string, Row>) {
	const inserts: Row[] = [];
	const updates: Update[] = [];
	const deletes: Row[] = [];
	for (const [id, row] of added) {
		const oldRow = removed.get(id);
		if (oldRow === undefined) {
			inserts.push(row);
		} else {
			updates.push({ row, oldRow });
		}
	}
	for (const [id, row] of removed) {
		if (!added.has(id)) {
			deletes.push(row);
		}
	}
	return { inserts, updates, deletes };
}

// The rows by their key's values. A key that two of them share isn't unique.
function byKey(
	rows: Row[],
	key: string[],
	columns: string[],
): Map<string, Row> {
	const places = placesOf(key, columns);
	const found = new Map<string, Row>();
	for (const row of rows) {
		const id = JSON.stringify(places.map((place) => row[place]));
		if (found.has(id)) {
			throw new InvalidStatementError(
				`The key (${key.join(", ")}) isn't unique`,
			);
		}
		found.set(id, row);
	}
	return found;
}

// Where the key's columns are in the statement
function placesOf(key: string[], columns: string[]): number[] {
	return key.map((name) => {
		const place = columns.indexOf(name);
		if (place === -1) {
			throw new InvalidStatementError(
				`The key has column '${name}', which the statement doesn't select`,
			);
		}
		return place;
	});
}
