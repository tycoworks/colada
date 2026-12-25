import { fromJson, toJson } from "@bufbuild/protobuf";
import { ListValueSchema, ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
	ConnectorService,
	type QueryRequest,
	type SubscribeRequest,
} from "@tycoworks/colada-protocol";
import { once } from "node:events";
import { createServer } from "node:http2";
import {
	DatabaseUnavailableError,
	InvalidStatementError,
	type Batch,
	type Database,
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
							throw toConnectError(error, signal);
						}
					},
					async *subscribe(request, { signal }) {
						const batches = database.subscribe(
							toStatement(request),
							request.key,
							signal,
						);
						try {
							for await (const batch of batches) {
								yield toSubscribeResponse(batch);
							}
						} catch (error) {
							throw toConnectError(error, signal);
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

// The contract wraps each value in a message, and a database takes and gives plain ones

function toStatement({
	sql,
	params,
}: QueryRequest | SubscribeRequest): Statement {
	return { sql, params: params.map((value) => toJson(ValueSchema, value)) };
}

function toQueryResponse(rows: Row[]) {
	return { rows: rows.map((row) => fromJson(ListValueSchema, row)) };
}

function toSubscribeResponse({ timestamp, changes }: Batch) {
	return {
		timestamp,
		changes: changes.map(({ operation, row }) => ({
			operation,
			row: fromJson(ListValueSchema, row),
		})),
	};
}

// Why a call failed, in gRPC's terms
function toConnectError(error: unknown, signal: AbortSignal): unknown {
	// A call that was stopped fails with why it was stopped
	if (signal.aborted) {
		return signal.reason;
	}
	if (error instanceof InvalidStatementError) {
		return new ConnectError(error.message, Code.InvalidArgument);
	}
	if (error instanceof DatabaseUnavailableError) {
		return new ConnectError(error.message, Code.Unavailable);
	}
	return error;
}
