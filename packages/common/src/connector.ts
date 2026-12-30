// Runs SQL on the app's database, through the connector
import { fromJsonString } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import {
	Code,
	ConnectError,
	createClient,
	type Interceptor,
} from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { context, propagation } from "@opentelemetry/api";
import { ConnectorService } from "@tycoworks/colada-protocol";
import {
	Health,
	HealthCheckResponse_ServingStatus as ServingStatus,
} from "@tycoworks/colada-protocol/health";
import { log } from "./log.ts";

export interface Connector {
	// Whether the connector answers, and can reach its database
	isReady(signal: AbortSignal): Promise<boolean>;
	// Aborting a call's signal ends it
	query(statement: Statement, signal?: AbortSignal): Promise<Row[]>;
	// The same rows, then every change to them. A subscription can leave out the rows.
	subscribe(
		subscription: Subscription,
		signal?: AbortSignal,
	): AsyncIterable<Batch<Row>>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	// Each one can be anything JSON holds
	params: unknown[];
}

// A statement to follow, rather than run once
interface Subscription {
	statement: Statement;
	// The columns that identify a row, by name
	key: string[];
	// Whether the rows come first, before any changes
	snapshot: boolean;
	// The time to start from, which an earlier batch gave. It's now if there's none.
	from?: bigint | undefined;
}

// A row's values, in the order the statement selects them
export type Row = unknown[];

// The changes the database made at one time. A subscription's first batch is its rows as inserts, and is empty when it
// has none or leaves them out.
export interface Batch<T> {
	timestamp: bigint;
	changes: Changes<T>;
}

export interface Changes<T> {
	inserts: T[];
	updates: Update<T>[];
	// Rows as they were
	deletes: T[];
}

// A row that changed
interface Update<T> {
	// As it is now
	row: T;
	// As it was
	oldRow: T;
}

export function connectTo(url: string): Connector {
	const transport = createGrpcTransport({
		baseUrl: url,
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
			return responses.flatMap(({ rows }) => rows.map(toRow));
		},
		async *subscribe({ statement, key, snapshot, from }, signal) {
			const request = { ...toRequest(statement), key, snapshot, from };
			const responses = client.subscribe(request, { signal });
			try {
				for await (const response of responses) {
					const { timestamp } = response;
					yield { timestamp, changes: mapChanges(response, toRow) };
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

// Whether a subscription failed because the database no longer has the changes since the time it starts from
export function isTooOld(error: unknown): boolean {
	return error instanceof ConnectError && error.code === Code.OutOfRange;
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
		params: params.map((param) =>
			fromJsonString(ValueSchema, JSON.stringify(param)),
		),
	};
}

function toRow(json: string): Row {
	const values: unknown = JSON.parse(json);
	if (!Array.isArray(values)) {
		throw new Error("The connector sent a row that isn't a list");
	}
	return values;
}
