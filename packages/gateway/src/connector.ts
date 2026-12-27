// Reads the app's views, through the connector
import type { MessageInitShape } from "@bufbuild/protobuf";
import { Code, ConnectError, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import {
	ConnectorService,
	type SelectionSchema,
} from "@tycoworks/colada-protocol";
import { GraphQLError } from "graphql";
import assert from "node:assert/strict";

export interface Connector {
	// Aborting a call's signal ends it
	query(request: Request, signal?: AbortSignal): Promise<Row[]>;
	// The rows, then every change to them. The request has to select the view's key.
	subscribe(request: Request, signal?: AbortSignal): AsyncIterable<Changes>;
}

export interface Request {
	// The view to read
	from: string;
	// By the view's own names for its columns
	selection: MessageInitShape<typeof SelectionSchema>;
}

// The changes the database made at one time. A subscription's first are its rows, as inserts.
export interface Changes {
	inserts: Row[];
	// Rows as they are now
	updates: Row[];
	// Rows as they were
	deletes: Row[];
}

// A row's values, in the order the request selects them
export type Row = unknown[];

export function connectTo(url: string): Connector {
	const client = createClient(
		ConnectorService,
		createGrpcTransport({ baseUrl: url }),
	);
	return {
		async query(request, signal) {
			try {
				const responses = await Array.fromAsync(
					client.query(request, { signal }),
				);
				return responses.flatMap(({ rows }) => rows.map(toRow));
			} catch (error) {
				throw toClientError(error);
			}
		},
		async *subscribe(request, signal) {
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
					throw toClientError(error);
				}
			}
		},
	};
}

// Clients see why their request was refused, so they can fix it. Any other error is for the log, and they only
// see that there was one.
function toClientError(error: unknown): unknown {
	const { code, rawMessage } = ConnectError.from(error);
	return code === Code.InvalidArgument ? new GraphQLError(rawMessage) : error;
}

function toRow(json: string): Row {
	const values: unknown = JSON.parse(json);
	assert(Array.isArray(values), "The connector sent a row that isn't a list");
	return values;
}
