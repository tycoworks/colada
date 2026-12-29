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
import { log } from "./log.ts";

export interface Connector {
	// Whether the connector answers, and can reach its database
	isReady(signal: AbortSignal): Promise<boolean>;
	// Aborting a call's signal ends it
	query(statement: Statement, signal?: AbortSignal): Promise<Row[]>;
	// The rows, then every change to them. The key is the columns that identify a row, by name.
	subscribe(
		statement: Statement,
		key: string[],
		signal?: AbortSignal,
	): AsyncIterable<Changes>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	// Each one can be anything JSON holds
	params: unknown[];
}

// The changes the database made at one time. A subscription's first are its rows, as inserts.
export interface Changes {
	inserts: Row[];
	// Rows as they are now
	updates: Row[];
	// Rows as they were
	deletes: Row[];
}

// A row's values, in the order the statement selects them
export type Row = unknown[];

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
		async *subscribe(statement, key, signal) {
			const request = { ...toRequest(statement), key };
			const responses = client.subscribe(request, { signal });
			try {
				for await (const { inserts, updates, deletes } of responses) {
					yield {
						inserts: inserts.map(toRow),
						updates: updates.map(({ row }) => toRow(row)),
						deletes: deletes.map(toRow),
					};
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
