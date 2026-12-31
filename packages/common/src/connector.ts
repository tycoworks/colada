// Runs SQL on the app's database, through the connector
import { fromJsonString } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { createClient, type Interceptor } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { context, propagation } from "@opentelemetry/api";
import { ConnectorService } from "@tycoworks/colada-protocol";
import {
	Health,
	HealthCheckResponse_ServingStatus as ServingStatus,
} from "@tycoworks/colada-protocol/health";
import { encodeJsonParams } from "drizzle-orm/postgres/client/dist/encode";
import { log } from "./log.ts";

export interface Connector {
	// Whether the connector answers, and can reach its database
	isReady(signal: AbortSignal): Promise<boolean>;
	// Aborting a call's signal ends it
	query(statement: Statement, signal?: AbortSignal): Promise<RowValues[]>;
	// The same rows, then every change to them. A subscription can leave out the rows.
	subscribe(
		subscription: Subscription,
		signal?: AbortSignal,
	): AsyncIterable<Batch<RowValues>>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	// Each one can be null, text, a boolean, any number, a date, bytes, or a list of these. Anything else goes as JSON.
	params: unknown[];
}

// A statement to follow, rather than run once
interface Subscription {
	statement: Statement;
	// The columns that identify a row, by name
	key: string[];
	// Whether the rows come first when it starts, before any changes
	snapshot: boolean;
	// The time to carry on from, which an earlier batch gave, with only the changes after it. It starts again from now if
	// the database can't go back that far.
	from?: bigint | undefined;
	// How many milliseconds can pass with nothing to send before a heartbeat comes, which is an empty batch with the
	// latest timestamp. None come unless it's given.
	heartbeatMs?: number | undefined;
}

// A row's values, in the order the statement selects them
export type RowValues = unknown[];

// The changes the database made at one time. A subscription's first batch is its rows as inserts, and is empty when it
// has none, leaves them out, or carries on from a time. A later one is only empty when it's a heartbeat.
export interface Batch<T> {
	timestamp: bigint;
	// Whether the subscription had to start again. Only its first batch can say so.
	restarted: boolean;
	changes: Changes<T>;
}

/** The changes made to a view at one time */
export interface Changes<T> {
	/** The new rows */
	inserts: T[];
	/** The rows that changed */
	updates: Update<T>[];
	/** The deleted rows, as they were */
	deletes: T[];
}

/** A row that changed */
export interface Update<T> {
	/** The row after the change */
	row: T;
	/** The row before the change */
	oldRow: T;
}

// How long a connection is silent before a ping checks that the connector is still there. Without one, a caller waits
// forever for a connector whose machine is gone.
const PING_INTERVAL_MS = 10_000;

export function connectTo(url: string): Connector {
	const transport = createGrpcTransport({
		baseUrl: url,
		pingIntervalMs: PING_INTERVAL_MS,
		interceptors: [sendTrace],
	});
	const client = createClient(ConnectorService, transport);
	const health = createClient(Health, transport);
	return {
		async isReady(signal) {
			try {
				const { status } = await health.check({}, { signal });
				return status === ServingStatus.SERVING;
			} catch (error) {
				log.warn({ err: error }, "The connector didn't answer");
				return false;
			}
		},
		async query(statement, signal) {
			const responses = await Array.fromAsync(
				client.query(toRequest(statement), { signal }),
			);
			return responses.flatMap(({ rows }) => rows.map(toRowValues));
		},
		async *subscribe({ statement, key, snapshot, from, heartbeatMs }, signal) {
			const options = { key, snapshot, from, heartbeatMs };
			const request = { ...toRequest(statement), ...options };
			const responses = client.subscribe(request, { signal });
			try {
				for await (const response of responses) {
					const { timestamp, restarted } = response;
					const changes = mapChanges(response, toRowValues);
					yield { timestamp, restarted, changes };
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

// The same changes, with each row made into something else
function mapChanges<T, U>(
	{ inserts, updates, deletes }: Changes<T>,
	convert: (row: T) => U,
): Changes<U> {
	return {
		inserts: inserts.map(convert),
		updates: updates.map(({ row, oldRow }) => ({
			row: convert(row),
			oldRow: convert(oldRow),
		})),
		deletes: deletes.map(convert),
	};
}

// Tells the connector which trace a call belongs to, since the gRPC library doesn't
const sendTrace: Interceptor = (next) => (request) => {
	propagation.inject(context.active(), request.header, {
		set: (headers, name, value) => {
			headers.set(name, value);
		},
	});
	return next(request);
};

function toRequest({ sql, params }: Statement) {
	return {
		sql,
		params: encodeJsonParams(params).map((param) => {
			// JSON has no NaN or infinity, so every number goes as text
			const value = typeof param === "number" ? String(param) : param;
			return fromJsonString(ValueSchema, JSON.stringify(value));
		}),
	};
}

function toRowValues(json: string): RowValues {
	const values: unknown = JSON.parse(json);
	if (!Array.isArray(values)) {
		throw new Error("The connector sent a row that isn't a list");
	}
	return values;
}
