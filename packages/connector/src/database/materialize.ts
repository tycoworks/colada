// Reads Materialize, over Postgres's protocol
import type pg from "pg";
import { toBatches, type Fetched, type SubscribeRow } from "./changes.ts";
import { openConnections, run, type DatabaseSettings } from "./connections.ts";
import type { Database, Result, Row, Statement } from "./types.ts";
import { typeNameOf } from "./values.ts";

const CURSOR = "changes";

// Most fetches give only a few rows, since each gives what's there. The limit is for the first rows.
const FETCH_SIZE = 1000;

// Leaves each value as text, for toBatches to parse the ones it sends
const AS_TEXT = { getTypeParser: () => (text: string) => text };

export function materialize(settings: DatabaseSettings): Database {
	const connections = openConnections(settings);
	// Checks have their own, so they still work when all the others are in use
	const checks = openConnections(settings);
	return {
		query: (statement, signal) =>
			connections.forQuery(signal, (connection) =>
				readRows(connection, statement),
			),
		subscribe: (statement, key, signal) =>
			connections.forSubscription(signal, (connection) =>
				toBatches(readChanges(connection, statement), key),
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
): Promise<Result> {
	await run(connection, { text: "BEGIN READ ONLY" });
	const { fields, rows } = await run<Row>(connection, {
		text: sql,
		values: params,
	});
	await run(connection, { text: "COMMIT" });
	const columns = fields.map(({ name, dataTypeID }) => ({
		name,
		type: typeNameOf(dataTypeID),
	}));
	return { columns, rows };
}

// Runs a statement in SUBSCRIBE, which sends its rows, and then every change to them. It's read through a
// cursor, so a slow caller's changes wait in Materialize.
async function* readChanges(
	connection: pg.ClientBase,
	statement: Statement,
): AsyncGenerator<Fetched> {
	await openCursor(connection, statement);
	while (true) {
		// Waits until there's at least one row
		const fetched = await run<SubscribeRow>(connection, {
			text: `FETCH ${String(FETCH_SIZE)} ${CURSOR}`,
			types: AS_TEXT,
		});
		// There are none once the subscription has ended, as it does when its rows can never change
		if (fetched.rows.length === 0) {
			return;
		}
		yield fetched;
	}
}

async function openCursor(
	connection: pg.ClientBase,
	{ sql, params }: Statement,
) {
	// A cursor needs a transaction. It's idle while the caller works through a batch, and mustn't end for that.
	await run(connection, {
		text: "SET idle_in_transaction_session_timeout = 0",
	});
	await run(connection, { text: "BEGIN" });
	await run(connection, {
		// The new line is for SQL that ends in a comment
		text: `DECLARE ${CURSOR} CURSOR FOR SUBSCRIBE (${sql}\n) WITH (SNAPSHOT, PROGRESS)`,
		values: params,
	});
}
