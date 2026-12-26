// Runs SQL on the app's database, through the connector
import { createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";

export interface Connector {
	// Aborting a call's signal ends it
	query(sql: string, signal?: AbortSignal): Promise<Row[]>;
	// The rows, then every change to them. The key is the columns that identify a row, by their places in
	// the SQL.
	subscribe(
		sql: string,
		key: number[],
		signal?: AbortSignal,
	): AsyncIterable<Changes>;
}

// The changes the database made at one time. A subscription's first are its rows, as inserts.
export interface Changes {
	inserts: Row[];
	// Rows as they are now
	updates: Row[];
	// Rows as they were
	deletes: Row[];
}

// A row's values, in the order the SQL selects them
export type Row = unknown[];

export function connectTo(url: string): Connector {
	const client = createClient(
		ConnectorService,
		createGrpcTransport({ baseUrl: url }),
	);
	return {
		async query(sql, signal) {
			const rows: Row[] = [];
			for await (const response of client.query({ sql }, { signal })) {
				for (const row of response.rows) {
					rows.push(toRow(row));
				}
			}
			return rows;
		},
		async *subscribe(sql, key, signal) {
			const responses = client.subscribe({ sql, key }, { signal });
			try {
				for await (const { inserts, updates, deletes } of responses) {
					yield {
						inserts: inserts.map(toRow),
						updates: updates.map(toRow),
						deletes: deletes.map(toRow),
					};
				}
			} catch (error) {
				// The caller left, which is how most subscriptions end, and not a failure
				if (signal?.aborted !== true) {
					throw error;
				}
			}
		},
	};
}

function toRow(json: string): Row {
	const values: unknown = JSON.parse(json);
	assert(Array.isArray(values), "The connector sent a row that isn't a list");
	return values;
}
