import { fromJson, toJson } from "@bufbuild/protobuf";
import {
	ListValueSchema,
	ValueSchema,
	type Value,
} from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import { once } from "node:events";
import { createServer } from "node:http2";
import type { Batch, Database } from "../database/types.ts";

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
					async *query({ sql, params }, { signal }) {
						const statement = { sql, params: fromValues(params) };
						yield toResponse(await database.query(statement, signal));
					},
					async *subscribe({ sql, params, key }, { signal }) {
						const statement = { sql, params: fromValues(params) };
						const batches = database.subscribe(statement, key, signal);
						try {
							for await (const batch of batches) {
								yield toResponse(batch);
							}
						} catch (error) {
							// A call that was stopped fails with why it was stopped
							signal.throwIfAborted();
							throw error;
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

function fromValues(values: Value[]) {
	return values.map((value) => toJson(ValueSchema, value));
}

function toResponse({ timestamp, changes }: Batch) {
	return {
		timestamp,
		changes: changes.map(({ operation, row }) => ({
			operation,
			row: fromJson(ListValueSchema, row),
		})),
	};
}
