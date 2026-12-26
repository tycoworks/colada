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
import { selectRows } from "../sql/select.ts";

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
							const statement = toQuery(request, views);
							yield toQueryResponse(await database.query(statement, signal));
						} catch (error) {
							const { from: view, sql } = request;
							throw toConnectError(error, { view, sql }, signal);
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
							throw toConnectError(error, { sql: request.sql }, signal);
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

// A query names a view, or holds SQL until the gateway stops sending it
function toQuery(request: QueryRequest, views: Map<string, View>): Statement {
	const { from, selection = NOTHING } = request;
	return from === ""
		? toStatement(request)
		: selectRows(viewNamed(from, views), selection);
}

function viewNamed(name: string, views: Map<string, View>): View {
	const view = views.get(name);
	if (view === undefined) {
		throw new InvalidRequestError(`schema.yaml has no source '${name}'`);
	}
	return view;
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
	asked: { view?: string; sql: string },
	signal: AbortSignal,
): unknown {
	// A call that was stopped fails with why it was stopped
	if (signal.aborted) {
		return signal.reason;
	}
	log.error({ err: error, ...asked }, "A call failed");
	if (
		error instanceof InvalidRequestError ||
		error instanceof InvalidStatementError
	) {
		return new ConnectError(error.message, Code.InvalidArgument);
	}
	if (error instanceof DatabaseUnavailableError) {
		return new ConnectError(error.message, Code.Unavailable);
	}
	if (error instanceof TooManySubscriptionsError) {
		return new ConnectError(error.message, Code.ResourceExhausted);
	}
	return error;
}
