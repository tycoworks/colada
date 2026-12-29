import { toJson } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
	ConnectorService,
	type QueryRequest,
	type SubscribeRequest,
} from "@tycoworks/colada-protocol";
import {
	Health,
	HealthCheckResponse_ServingStatus as ServingStatus,
} from "@tycoworks/colada-protocol/health";
import { log } from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import {
	DatabaseUnavailableError,
	InvalidStatementError,
	TimestampTooOldError,
	TooManySubscriptionsError,
	type Batch,
	type Database,
	type Row,
	type Statement,
	type Subscription,
} from "../database/types.ts";
import { traceCalls } from "./tracing.ts";

// The name Kubernetes gives when it asks whether the connector is alive, and not whether it's ready
const LIVENESS = "liveness";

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
			interceptors: [traceCalls],
			routes: (router) => {
				router.service(Health, {
					check: async ({ service }, { signal }) => ({
						status:
							service === LIVENESS
								? ServingStatus.SERVING
								: await statusOf(database, signal),
					}),
				});
				router.service(ConnectorService, {
					async *query(request, { signal }) {
						try {
							const statement = toStatement(request);
							const rows = await database.query(statement, signal);
							yield { rows: toJsonRows(rows) };
						} catch (error) {
							throw toConnectError(error, request.sql, signal);
						}
					},
					async *subscribe(request, { signal }) {
						try {
							const subscription = toSubscription(request);
							const batches = database.subscribe(subscription, signal);
							for await (const batch of batches) {
								yield toSubscribeResponse(batch);
							}
						} catch (error) {
							throw toConnectError(error, request.sql, signal);
						}
					},
				});
			},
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

// The connector is ready when its database is
async function statusOf(
	database: Database,
	signal: AbortSignal,
): Promise<ServingStatus> {
	try {
		await database.check(signal);
		return ServingStatus.SERVING;
	} catch (error) {
		log.warn({ err: error }, "The database isn't ready");
		return ServingStatus.NOT_SERVING;
	}
}

function toStatement({
	sql,
	params,
}: QueryRequest | SubscribeRequest): Statement {
	return { sql, params: params.map((value) => toJson(ValueSchema, value)) };
}

function toSubscription(request: SubscribeRequest): Subscription {
	const { key, snapshot = true, from } = request;
	return { statement: toStatement(request), key, snapshot, from };
}

function toSubscribeResponse(batch: Batch) {
	return {
		timestamp: batch.timestamp,
		inserts: toJsonRows(batch.inserts),
		updates: batch.updates.map(({ row, oldRow }) => ({
			row: JSON.stringify(row),
			oldRow: JSON.stringify(oldRow),
		})),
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
	if (error instanceof TimestampTooOldError) {
		return new ConnectError(error.message, Code.OutOfRange);
	}
	if (error instanceof DatabaseUnavailableError) {
		return new ConnectError(error.message, Code.Unavailable);
	}
	if (error instanceof TooManySubscriptionsError) {
		return new ConnectError(error.message, Code.ResourceExhausted);
	}
	return error;
}
