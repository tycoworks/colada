// Reads Materialize, over Postgres's protocol
import type pg from "pg";
import { toBatches, type Timestamp } from "../database/changes.ts";
import {
	openConnections,
	run,
	type DatabaseSettings,
} from "../database/connections.ts";
import { createMetrics, type Metrics } from "../database/metrics.ts";
import {
	InvalidStatementError,
	type Batch,
	type Database,
	type Row,
	type Statement,
	type Subscription,
} from "../database/types.ts";

const CURSOR = "changes";

// Most fetches give only a few rows, since each gives what's there. The limit is for the first rows.
const FETCH_SIZE = 1000;

// What Materialize says when its history doesn't go back to a timestamp
const TOO_OLD = "could not find a valid timestamp for the query";

// What one FETCH gives from SUBSCRIBE (...) WITH (PROGRESS)
export interface Fetched {
	fields: { name: string }[];
	rows: SubscribeRow[];
}

export type SubscribeRow = [
	timestamp: string,
	// True in a row that only says every earlier timestamp is complete
	progressed: boolean,
	// How many copies of the row came, or went if it's negative
	diff: string | null,
	// What the statement selects
	...values: Row,
];

// Where the statement's own columns start
const VALUES = 3;

export function materialize(settings: DatabaseSettings): Database {
	const metrics = createMetrics();
	const connections = openConnections(settings, metrics);
	// Checks have one of their own, so they still work when all the others are in use
	const checks = openConnections({ ...settings, maxQueries: 1 }, metrics);
	metrics.reportUsage(settings, connections.usage);
	return {
		query: (statement, signal) =>
			connections.forQuery(signal, (connection) =>
				readRows(connection, statement),
			),
		subscribe: (subscription, signal) =>
			connections.forSubscription(signal, (connection) =>
				subscribe(connection, subscription, metrics),
			),
		check: async (signal) => {
			await checks.forQuery(signal, (connection) =>
				run(connection, { text: "SELECT 1" }),
			);
		},
	};
}

// Runs a statement in a transaction that refuses to write
async function readRows(
	connection: pg.ClientBase,
	{ sql, params }: Statement,
): Promise<Row[]> {
	await run(connection, { text: "BEGIN READ ONLY" });
	const { rows } = await run<Row>(connection, {
		text: sql,
		values: params,
	});
	await run(connection, { text: "COMMIT" });
	return rows;
}

// Carries on from the subscription's timestamp, if it has one, or starts again if Materialize can't go back that far
async function* subscribe(
	connection: pg.ClientBase,
	subscription: Subscription,
	metrics: Metrics,
): AsyncGenerator<Batch> {
	const { key, from, heartbeatMs } = subscription;
	const follow = (start: Subscription, restarted: boolean) =>
		toBatches(
			metrics.trackDelay(byTimestamp(readChanges(connection, start))),
			key,
			restarted,
			heartbeatMs,
		);
	try {
		yield* follow(subscription, false);
	} catch (error) {
		if (from === undefined || !isTooOld(error)) {
			throw error;
		}
		await run(connection, { text: "ROLLBACK" });
		yield* follow({ ...subscription, from: undefined }, true);
	}
}

function isTooOld(error: unknown): boolean {
	return error instanceof InvalidStatementError && error.message === TOO_OLD;
}

// Runs a statement in SUBSCRIBE, which sends its rows if they're wanted, and then every change. It's read through a
// cursor, so a slow caller's changes wait in Materialize.
async function* readChanges(
	connection: pg.ClientBase,
	subscription: Subscription,
): AsyncGenerator<Fetched> {
	await openCursor(connection, subscription);
	while (true) {
		const fetched = await fetchRows(connection);
		// There are none once the subscription has ended, as it does when its rows can never change
		if (fetched.rows.length === 0) {
			return;
		}
		yield fetched;
	}
}

async function openCursor(
	connection: pg.ClientBase,
	{ statement: { sql, params }, snapshot, from }: Subscription,
) {
	// A cursor needs a transaction. It's idle while the caller works through a batch, and mustn't end for that.
	await run(connection, {
		text: "SET idle_in_transaction_session_timeout = 0",
	});
	await run(connection, { text: "BEGIN" });
	// AS OF fails when the history doesn't go back that far, where AS OF AT LEAST would skip what's missing
	const start = from === undefined ? "" : `AS OF ${String(from)}`;
	const withRows = snapshot && from === undefined;
	await run(connection, {
		// The new line is for SQL that ends in a comment
		text: `DECLARE ${CURSOR} CURSOR FOR SUBSCRIBE (${sql}\n) WITH (SNAPSHOT ${String(withRows)}, PROGRESS) ${start}`,
		values: params,
	});
}

// Waits until there's at least one row. Materialize looks for the timestamp to start from here, and not when the
// cursor opens.
async function fetchRows(connection: pg.ClientBase): Promise<Fetched> {
	return run<SubscribeRow>(connection, {
		text: `FETCH ${String(FETCH_SIZE)} ${CURSOR}`,
	});
}

// Holds each timestamp's rows until they're complete. Materialize never goes back to an earlier timestamp,
// so the first row of the next one completes them.
export async function* byTimestamp(
	fetches: AsyncIterable<Fetched>,
): AsyncGenerator<Timestamp> {
	let current: Timestamp | undefined;
	for await (const { fields, rows } of fetches) {
		const columns = fields.slice(VALUES).map(({ name }) => name);
		for (const [time, progressed, diff, ...row] of rows) {
			const timestamp = BigInt(time);
			if (current?.timestamp !== timestamp) {
				if (current !== undefined) {
					yield current;
				}
				current = { timestamp, columns, added: [], removed: [] };
			}
			if (!progressed) {
				const copies = Number(diff);
				const side = copies > 0 ? current.added : current.removed;
				side.push(...copiesOf(row, copies));
			}
		}
	}
	// The subscription has ended, so nothing more is coming
	if (current !== undefined) {
		yield current;
	}
}

// A row that came or went more than once is given twice, which is enough to see that the key isn't unique. Materialize
// cancels out identical rows itself.
function copiesOf(row: Row, copies: number): Row[] {
	return Math.abs(copies) === 1 ? [row] : [row, row];
}
