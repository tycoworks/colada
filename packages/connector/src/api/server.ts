import { create, toJson } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
	ConnectorService,
	SelectionSchema,
	type QueryRequest,
	type SubscribeRequest,
} from "@tycoworks/colada-protocol";
import { log, type View } from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import {
	DatabaseUnavailableError,
	InvalidRequestError,
	InvalidStatementError,
	TooManySubscriptionsError,
	type Batch,
	type Database,
	type Result,
	type Row,
	type Statement,
} from "../database/types.ts";
import { placeOfKey, selectRows } from "../sql/select.ts";

// What a request selects when it doesn't say
const NOTHING = create(SelectionSchema);

// Serves a database over gRPC on a port, and returns the function that stops it. Stopping ends the open
// calls, since a subscription never ends by itself.
export async function serve(
	port: number,
	views: Map<string, View>,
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
							const statement = toStatement(request, views);
							yield toQueryResponse(await database.query(statement, signal));
						} catch (error) {
							throw toConnectError(error, request, signal);
						}
					},
					async *subscribe(request, { signal }) {
						try {
							const statement = toStatement(request, views);
							const key = toKey(request, views);
							const batches = database.subscribe(statement, key, signal);
							for await (const batch of batches) {
								yield toSubscribeResponse(batch);
							}
						} catch (error) {
							throw toConnectError(error, request, signal);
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

// A request names a view, or holds SQL until the gateway stops sending it
function toStatement(
	{ from, selection = NOTHING, sql, params }: QueryRequest | SubscribeRequest,
	views: Map<string, View>,
): Statement {
	return from === ""
		? { sql, params: params.map((value) => toJson(ValueSchema, value)) }
		: selectRows(viewNamed(from, views), selection);
}

// The columns that identify a row, by their places in what's selected
function toKey(
	{ from, selection = NOTHING, key }: SubscribeRequest,
	views: Map<string, View>,
): number[] {
	return from === "" ? key : [placeOfKey(viewNamed(from, views), selection)];
}

function viewNamed(name: string, views: Map<string, View>): View {
	const view = views.get(name);
	if (view === undefined) {
		throw new InvalidRequestError(`schema.yaml has no source '${name}'`);
	}
	return view;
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
	{ from: view, sql }: QueryRequest | SubscribeRequest,
	signal: AbortSignal,
): unknown {
	// A call that was stopped fails with why it was stopped
	if (signal.aborted) {
		return signal.reason;
	}
	log.error({ err: error, view, sql }, "A call failed");
	if (error instanceof InvalidRequestError) {
		return new ConnectError(error.message, Code.InvalidArgument);
	}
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
