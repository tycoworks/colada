import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService, SelectionSchema } from "@tycoworks/colada-protocol";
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
} from "../database/types.ts";

// What a request selects when it doesn't say
const NOTHING = create(SelectionSchema);

// Serves a database's views over gRPC on a port, and returns the function that stops it. Stopping ends the open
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
					async *query({ from, selection = NOTHING }, { signal }) {
						try {
							const view = viewNamed(from, views);
							const result = await database.query(view, selection, signal);
							yield toQueryResponse(result);
						} catch (error) {
							throw toConnectError(error, from, signal);
						}
					},
					async *subscribe({ from, selection = NOTHING }, { signal }) {
						try {
							const view = viewNamed(from, views);
							const batches = database.subscribe(view, selection, signal);
							for await (const batch of batches) {
								yield toSubscribeResponse(batch);
							}
						} catch (error) {
							throw toConnectError(error, from, signal);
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
	view: string,
	signal: AbortSignal,
): unknown {
	// A call that was stopped fails with why it was stopped
	if (signal.aborted) {
		return signal.reason;
	}
	log.error({ err: error, view }, "A call failed");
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
