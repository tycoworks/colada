import { toJson } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
	ConnectorService,
	type QueryRequest,
	type SubscribeRequest,
} from "@tycoworks/colada-protocol";
import { log } from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import {
	DatabaseUnavailableError,
	InvalidStatementError,
	TooManySubscriptionsError,
	type Batch,
	type Database,
	type Result,
	type Row,
	type Statement,
} from "../database/types.ts";

// Serves a database over gRPC on a port, and returns the function that stops it. Stopping ends the open
// calls, since a subscription never ends by itself.
export async function serve(
	port: number,
	database: Database,
): Promise<() => void> {
	const shutdown = new AbortController();
	const server = createServer(
		connectNodeAdapter({
			shutdownSignal: shutdown.signal,
			routes: (router) =>
				router.service(ConnectorService, {
					async *query(request, { signal }) {
						try {
							const statement = toStatement(request);
							yield toQueryResponse(await database.query(statement, signal));
						} catch (error) {
							throw toConnectError(error, request.sql, signal);
						}
					},
					async *subscribe(request, { signal }) {
						try {
							const statement = toStatement(request);
							const batches = database.subscribe(
								statement,
								request.key,
								signal,
							);
							for await (const batch of batches) {
								yield toSubscribeResponse(batch);
							}
						} catch (error) {
							throw toConnectError(error, request.sql, signal);
						}
					},
				}),
		}),
	);
	server.listen(port);
	await once(server, "listening");
	return () => {
		shutdown.abort(
			new ConnectError("The connector is shutting down", Code.Unavailable),
		);
		server.close();
	};
}

function toStatement({
	sql,
	params,
}: QueryRequest | SubscribeRequest): Statement {
	return { sql, params: params.map((value) => toJson(ValueSchema, value)) };
}

function toQueryResponse({ columns, rows }: Result) {
	return { columns, rows: toJsonRows(rows) };
}

function toSubscribeResponse(batch: Batch) {
	return {
		columns: batch.columns,
		timestamp: batch.timestamp,
		inserts: toJsonRows(batch.inserts),
		updates: toJsonRows(batch.updates),
		deletes: toJsonRows(batch.deletes),
	};
}

function toJsonRows(rows: Row[]) {
	return rows.map((row) => JSON.stringify(row));
}

// Logs why a call failed, and returns the reason in gRPC's terms
function toConnectError(
	error: unknown,
	sql: string,
	signal: AbortSignal,
): unknown {
	// A call that was stopped fails with why it was stopped
	if (signal.aborted) {
		return signal.reason;
	}
	log.error({ err: error, sql }, "A call failed");
	if (error instanceof InvalidStatementError) {
		return new ConnectError(error.message, Code.FailedPrecondition);
	}
	if (error instanceof DatabaseUnavailableError) {
		return new ConnectError(error.message, Code.Unavailable);
	}
	if (error instanceof TooManySubscriptionsError) {
		return new ConnectError(error.message, Code.ResourceExhausted);
	}
	return error;
}
