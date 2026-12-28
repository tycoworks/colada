// Counts what clients ask of each view, for Prometheus to read. The labels hold only the app's own names, and never
// anything that a client wrote.
import { Code, ConnectError } from "@connectrpc/connect";
import { metrics } from "@opentelemetry/api";
import { createTimer, Operation } from "@tycoworks/colada-common";
import { GraphQLError, type GraphQLResolveInfo } from "graphql";
import type { ArgumentValues } from "./arguments.ts";

// Answers a request for a view
type Resolver<Answer> = (
	parent: unknown,
	args: ArgumentValues,
	context: unknown,
	info: GraphQLResolveInfo,
) => Answer;

export type Metrics = ReturnType<typeof createMetrics>;

export function createMetrics() {
	const meter = metrics.getMeter("gateway");
	const startQuery = createTimer(
		meter,
		"colada.gateway.query.duration.milliseconds",
		"How long each query that worked took, in milliseconds",
	);
	const startSubscription = createTimer(
		meter,
		"colada.gateway.subscription.start.duration.milliseconds",
		"How long each subscription waited for its first rows, in milliseconds",
	);
	const open = meter.createUpDownCounter("colada.gateway.subscription.open", {
		description: "Subscriptions that are open",
	});
	const changes = meter.createCounter("colada.gateway.subscription.changes", {
		description:
			"Changes sent to clients, starting with an insert for each row",
	});
	const failures = meter.createCounter("colada.gateway.failures", {
		description: "Queries and subscriptions that failed, and why",
	});

	// Counts a request that failed. One whose client left hasn't.
	function countFailure(
		view: string,
		operation: Operation,
		error: unknown,
		signal?: AbortSignal,
	) {
		if (signal?.aborted !== true) {
			failures.add(1, { view, operation, reason: reasonFor(error) });
		}
	}

	return {
		// The same resolver, with each query counted
		query<T>(
			view: string,
			resolve: Resolver<Promise<T>>,
		): Resolver<Promise<T>> {
			return async (parent, args, context, info) => {
				const stop = startQuery();
				try {
					const rows = await resolve(parent, args, context, info);
					stop({ view });
					return rows;
				} catch (error) {
					countFailure(view, Operation.Query, error, info.getAbortSignal());
					throw error;
				}
			};
		},

		// The same resolver, with each subscription and what it sends counted
		subscription<T>(
			view: string,
			resolve: Resolver<AsyncIterable<T[]>>,
		): Resolver<AsyncIterable<T[]>> {
			return async function* (parent, args, context, info) {
				const stop = startSubscription();
				let started = false;
				open.add(1, { view });
				try {
					for await (const updates of resolve(parent, args, context, info)) {
						if (!started) {
							stop({ view });
							started = true;
						}
						changes.add(updates.length, { view });
						yield updates;
					}
				} catch (error) {
					countFailure(
						view,
						Operation.Subscription,
						error,
						info.getAbortSignal(),
					);
					throw error;
				} finally {
					open.add(-1, { view });
				}
			};
		},
	};
}

// Why a request failed, as one of gRPC's codes, which is how the connector says it. The gateway's own errors are about
// what the client asked for.
function reasonFor(error: unknown): string {
	const code =
		error instanceof GraphQLError
			? Code.InvalidArgument
			: ConnectError.from(error).code;
	return Code[code];
}
