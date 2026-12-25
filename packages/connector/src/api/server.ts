import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService, SelectionSchema } from "@tycoworks/colada-protocol";
import { once } from "node:events";
import { createServer } from "node:http2";
import type { Database } from "../database/types.ts";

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
					async *query({ source, selection = everything }, { signal }) {
						yield await database.query(source, selection, signal);
					},
					async *subscribe({ source, selection = everything }, { signal }) {
						try {
							yield* database.subscribe(source, selection, signal);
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

// What a call with no selection asks for: every column of every row
const everything = create(SelectionSchema);
