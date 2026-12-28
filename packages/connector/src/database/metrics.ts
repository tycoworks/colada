// Counts what only the connector can see of its database, for Prometheus to read. The names are OpenTelemetry's own
// where it has one.
import { metrics } from "@opentelemetry/api";
import type { ClientBase } from "pg";
import type { Fetched } from "./changes.ts";

const POOL = "db.client.connection.pool.name";
const STATE = "db.client.connection.state";
const QUERIES = { [POOL]: "queries" };
const SUBSCRIPTIONS = { [POOL]: "subscriptions" };
const USED = { [STATE]: "used" };

export interface Limits {
	maxQueries: number;
	maxSubscriptions: number;
}

// How many of each there are now
export interface Usage {
	queries: number;
	subscriptions: number;
	// Queries waiting for a connection
	waiting: number;
}

export type Metrics = ReturnType<typeof createMetrics>;

export function createMetrics() {
	const meter = metrics.getMeter("connector");
	const count = meter.createObservableUpDownCounter(
		"db.client.connection.count",
		{ description: "Connections in use" },
	);
	const max = meter.createObservableUpDownCounter("db.client.connection.max", {
		description: "The most connections that can be open",
	});
	const pending = meter.createObservableUpDownCounter(
		"db.client.connection.pending_requests",
		{ description: "Queries waiting for a connection" },
	);
	const lost = meter.createCounter("colada.connector.lost_connections", {
		description: "Connections to the database that were lost",
	});
	// Prometheus doesn't see an increase in a count that wasn't there before
	lost.add(0);
	const delay = meter.createObservableGauge(
		"colada.connector.delay.milliseconds",
		{
			description:
				"How old the data of the subscription furthest behind is, in milliseconds. It can be its client that's slow.",
			unit: "ms",
		},
	);

	// The time that each open subscription's data is from, or when it opened if it has none yet
	const times = new Map<AsyncIterable<Fetched>, number>();
	delay.addCallback((result) => {
		// Nothing is behind when there are no subscriptions
		const now = Date.now();
		result.observe(now - Math.min(now, ...times.values()));
	});

	return {
		// Reports the connections in use, as they are whenever Prometheus asks, and their limits
		reportUsage(limits: Limits, usage: () => Usage) {
			count.addCallback((result) => {
				const { queries, subscriptions } = usage();
				result.observe(queries, { ...QUERIES, ...USED });
				result.observe(subscriptions, { ...SUBSCRIPTIONS, ...USED });
			});
			max.addCallback((result) => {
				result.observe(limits.maxQueries, QUERIES);
				result.observe(limits.maxSubscriptions, SUBSCRIPTIONS);
			});
			pending.addCallback((result) => {
				result.observe(usage().waiting, QUERIES);
			});
		},

		// Counts a connection if the database or the network ends it, and only once, since it can give several errors
		countIfLost(connection: ClientBase) {
			connection.once("error", () => {
				lost.add(1);
			});
		},

		// The same fetches, with how far behind they are kept for as long as the subscription is open. Each has a row.
		async *trackDelay(
			fetches: AsyncIterable<Fetched>,
		): AsyncGenerator<Fetched> {
			times.set(fetches, Date.now());
			try {
				for await (const fetched of fetches) {
					const [timestamp] = fetched.rows[fetched.rows.length - 1];
					times.set(fetches, Number(timestamp));
					yield fetched;
				}
			} finally {
				times.delete(fetches);
			}
		},
	};
}
