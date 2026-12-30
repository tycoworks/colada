// Reads Materialize, over Postgres's protocol
import type pg from "pg";
import { toBatches, type Fetched, type SubscribeRow } from "./changes.ts";
import { openConnections, run, type DatabaseSettings } from "./connections.ts";
import { createMetrics, type Metrics } from "./metrics.ts";
import {
	InvalidStatementError,
	type Batch,
	type Database,
	type Row,
	type Statement,
	type Subscription,
} from "./types.ts";

const CURSOR = "changes";

// Most fetches give only a few rows, since each gives what's there. The limit is for the first rows.
const FETCH_SIZE = 1000;

// What Materialize says when its history doesn't go back to a timestamp
const TOO_OLD = "could not find a valid timestamp for the query";

// Leaves each value as text, for toBatches to parse the ones it sends
const AS_TEXT = { getTypeParser: () => (text: string) => text };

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
			metrics.trackDelay(readChanges(connection, start)),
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
		types: AS_TEXT,
	});
}
