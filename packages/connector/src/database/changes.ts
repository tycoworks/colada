// Turns what Materialize's SUBSCRIBE sends into batches, one for each timestamp
import {
	InvalidStatementError,
	type Batch,
	type Row,
	type Update,
} from "./types.ts";
import { TRUE, parserOf, type Parser } from "./values.ts";

// What one FETCH gives from SUBSCRIBE (...) WITH (PROGRESS)
export interface Fetched {
	fields: Field[];
	rows: SubscribeRow[];
}

// A column, as node-postgres describes it
interface Field {
	name: string;
	dataTypeID: number;
}

// Each value is the text Materialize writes for it
export type SubscribeRow = [
	timestamp: string,
	// True in a row that only says every earlier timestamp is complete
	progressed: string,
	diff: string | null,
	// What the statement selects
	...values: (string | null)[],
];

// Where the statement's own columns start
const VALUES = 3;

// A row's diff, which is how many copies of it came or went
const ADDED = "1";
const REMOVED = "-1";

// The first batch is the rows the subscription starts with, and says whether it's one that started again. The key is the
// columns that identify a row, by name. A heartbeat is an empty batch, sent when the last batch is heartbeatMs old, if
// that's given.
export async function* toBatches(
	fetches: AsyncIterable<Fetched>,
	key: string[],
	restarted: boolean,
	heartbeatMs?: number,
): AsyncGenerator<Batch> {
	let first = true;
	let lastSent = 0n;
	for await (const { timestamp, fields, rows } of byTimestamp(fetches)) {
		const columns = fields.slice(VALUES);
		const places = placesOf(key, columns);
		const time = BigInt(timestamp);
		const heartbeatDue =
			heartbeatMs !== undefined && time - lastSent >= heartbeatMs;
		// The first is sent even when it's empty, so the caller knows there are no rows yet
		if (first || rows.length > 0 || heartbeatDue) {
			yield {
				timestamp: time,
				restarted: first && restarted,
				...toChanges(rows, columns, places),
			};
			lastSent = time;
		}
		first = false;
	}
}

interface Timestamp {
	timestamp: string;
	fields: Field[];
	rows: SubscribeRow[];
}

// Holds each timestamp's rows until they're complete. Materialize never goes back to an earlier timestamp,
// so the first row of the next one completes them.
async function* byTimestamp(
	fetches: AsyncIterable<Fetched>,
): AsyncGenerator<Timestamp> {
	let current: Timestamp | undefined;
	for await (const { fields, rows } of fetches) {
		for (const row of rows) {
			const [timestamp, progressed] = row;
			if (current?.timestamp !== timestamp) {
				if (current !== undefined) {
					yield current;
				}
				current = { timestamp, fields, rows: [] };
			}
			if (progressed !== TRUE) {
				current.rows.push(row);
			}
		}
	}
	// The subscription has ended, so nothing more is coming
	if (current !== undefined) {
		yield current;
	}
}

// Materialize sends a changed row as the old one removed and the new one added, and the key pairs them
function toChanges(rows: SubscribeRow[], columns: Field[], key: number[]) {
	const { added, removed } = byKey(rows, columns, key);
	const parsers = columns.map(({ dataTypeID }) => parserOf(dataTypeID));
	const inserts: Row[] = [];
	const updates: Update[] = [];
	const deletes: Row[] = [];
	for (const [id, addedRow] of added) {
		const row = toRow(addedRow, parsers);
		const removedRow = removed.get(id);
		if (removedRow === undefined) {
			inserts.push(row);
		} else {
			updates.push({ row, oldRow: toRow(removedRow, parsers) });
		}
	}
	for (const [id, row] of removed) {
		if (!added.has(id)) {
			deletes.push(toRow(row, parsers));
		}
	}
	return { inserts, updates, deletes };
}

// The rows added and the rows removed, each by its key's values. Materialize cancels out identical rows
// itself, so a key with more than one of either isn't unique.
function byKey(rows: SubscribeRow[], columns: Field[], key: number[]) {
	const added = new Map<string, SubscribeRow>();
	const removed = new Map<string, SubscribeRow>();
	for (const row of rows) {
		const [, , diff] = row;
		const side = diff === ADDED ? added : removed;
		const id = JSON.stringify(key.map((place) => row[VALUES + place]));
		if ((diff !== ADDED && diff !== REMOVED) || side.has(id)) {
			const names = key.map((place) => columns[place].name).join(", ");
			throw new InvalidStatementError(`The key (${names}) isn't unique`);
		}
		side.set(id, row);
	}
	return { added, removed };
}

function toRow(row: SubscribeRow, parsers: Parser[]): Row {
	return parsers.map((parser, place) => {
		const text = row[VALUES + place];
		return text === null ? null : parser(text);
	});
}

// Where the key's columns are in the statement
function placesOf(key: string[], columns: Field[]): number[] {
	return key.map((name) => {
		const place = columns.findIndex((column) => column.name === name);
		if (place === -1) {
			throw new InvalidStatementError(
				`The key has column '${name}', which the statement doesn't select`,
			);
		}
		return place;
	});
}
