// Counts each run of the app's code, each query, and each subscription that fails, for Prometheus to read. A run of the
// app's code that fails is run again, and that's a run of its own. A query that fails isn't run again by itself.
import { metrics } from "@opentelemetry/api";
import type { Db, Mutation, Trigger } from "@tycoworks/colada";
import { createTimer } from "@tycoworks/colada-common";
import { getViewName } from "drizzle-orm";

// Runs something, and counts it under a name
type CountRun = <T>(name: string, run: () => Promise<T>) => Promise<T>;

// The same mutations, with each run counted
export function countMutations(
	mutations: Record<string, Mutation>,
): Record<string, Mutation> {
	const countRun = createRunCounter("mutation");
	return Object.fromEntries(
		Object.entries(mutations).map(([name, mutation]) => [
			name,
			{
				...mutation,
				handler: (ctx) =>
					countRun(name, async () => await mutation.handler(ctx)),
			},
		]),
	);
}

// The same triggers, with each run counted, and each time one missed changes
export function countTriggers(
	triggers: Record<string, Trigger>,
): Record<string, Trigger> {
	const countRun = createRunCounter("trigger");
	const countResync = createResyncCounter(Object.keys(triggers));
	return Object.fromEntries(
		Object.entries(triggers).map(([name, trigger]) => [
			name,
			{
				...trigger,
				handler: (ctx, changes) =>
					countRun(name, async () => await trigger.handler(ctx, changes)),
				onResync: async (ctx, rows) => {
					await countRun(name, async () => await trigger.onResync(ctx, rows));
					countResync(name);
				},
			},
		]),
	);
}

// The same query, with each run counted
export function countQueries(query: Db["query"]): Db["query"] {
	const countRun = createRunCounter("query", "view");
	return (view) => countRun(getViewName(view), () => query(view));
}

// Gives the function that counts each time the subscription to a trigger's view fails
export function createSubscriptionFailureCounter(): (trigger: string) => void {
	const meter = metrics.getMeter("worker");
	const failures = meter.createCounter(
		"colada.worker.trigger.subscription.failures",
		{ description: "Subscriptions to a trigger's view that failed" },
	);
	return (trigger) => {
		failures.add(1, { trigger });
	};
}

// Gives the function that counts each time a trigger missed changes
function createResyncCounter(triggers: string[]): (trigger: string) => void {
	const meter = metrics.getMeter("worker");
	const resyncs = meter.createCounter("colada.worker.trigger.resyncs", {
		description: "Times a trigger missed changes, and ran on the rows instead",
	});
	for (const trigger of triggers) {
		// Prometheus doesn't see an increase in a count that wasn't there before
		resyncs.add(0, { trigger });
	}
	return (trigger) => {
		resyncs.add(1, { trigger });
	};
}

function createRunCounter(type: string, label = type): CountRun {
	const meter = metrics.getMeter("worker");
	const startRun = createTimer(
		meter,
		`colada.worker.${type}.duration.milliseconds`,
		`How long each run of a ${type} that worked took, in milliseconds`,
	);
	const running = meter.createUpDownCounter(`colada.worker.${type}.running`, {
		description: `Runs of a ${type} that haven't finished`,
	});
	const failures = meter.createCounter(`colada.worker.${type}.failures`, {
		description: `Runs of a ${type} that failed`,
	});
	return async (name, run) => {
		const labels = { [label]: name };
		const stop = startRun();
		running.add(1, labels);
		try {
			const result = await run();
			stop(labels);
			return result;
		} catch (error) {
			failures.add(1, labels);
			throw error;
		} finally {
			running.add(-1, labels);
		}
	};
}
