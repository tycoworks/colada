// Runs SQL on the app's database, through the connector
import { fromJsonString } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";

export interface Connector {
	// Aborting a call's signal ends it
	query(statement: Statement, signal?: AbortSignal): Promise<Row[]>;
	// The rows, then every change to them. The key is the columns that identify a row, by their places in
	// the SQL.
	subscribe(
		statement: Statement,
		key: number[],
		signal?: AbortSignal,
	): AsyncIterable<Changes>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	// Each one can be anything JSON holds
	params: unknown[];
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
		async query(statement, signal) {
			const rows: Row[] = [];
			const responses = client.query(toRequest(statement), { signal });
			for await (const response of responses) {
				for (const row of response.rows) {
					rows.push(toRow(row));
				}
			}
			return rows;
		},
		async *subscribe(statement, key, signal) {
			const request = { ...toRequest(statement), key };
			const responses = client.subscribe(request, { signal });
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

function toRequest({ sql, params }: Statement) {
	return {
		sql,
		params: params.map((param) =>
			fromJsonString(ValueSchema, JSON.stringify(param)),
		),
	};
}

function toRow(json: string): Row {
	const values: unknown = JSON.parse(json);
	assert(Array.isArray(values), "The connector sent a row that isn't a list");
	return values;
}
