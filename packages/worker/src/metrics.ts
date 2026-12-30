// Counts each run of the app's code, each query, and each time a trigger is interrupted, and keeps how far behind each
// trigger is, for Prometheus to read. A run of the app's code that fails is run again, and that's a run of its own. A
// query that fails isn't run again by itself.
import { metrics, type Attributes } from "@opentelemetry/api";
import {
	createTimer,
	type Batch,
	type Connector,
} from "@tycoworks/colada-common";
import type { Mutation, Trigger } from "@tycoworks/colada-sdk";

// Runs something, and counts it with these labels
type CountRun = <T>(labels: Attributes, run: () => Promise<T>) => Promise<T>;

export type SubscriptionMetrics = ReturnType<typeof createSubscriptionMetrics>;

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
					countRun({ mutation: name }, async () => await mutation.handler(ctx)),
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
					countRun(
						{ trigger: name },
						async () => await trigger.handler(ctx, changes),
					),
				onResync: async (ctx, rows) => {
					await countRun(
						{ trigger: name },
						async () => await trigger.onResync(ctx, rows),
					);
					countResync(name);
				},
			},
		]),
	);
}

// The same connector, with each query counted
export function countQueries(connector: Connector): Connector {
	const countRun = createRunCounter("query");
	return {
		...connector,
		query: (statement, signal) =>
			countRun({}, () => connector.query(statement, signal)),
	};
}

// Counts each time a trigger is interrupted, and keeps how far behind it is
export function createSubscriptionMetrics(triggers: string[]) {
	return {
		countFailure: createInterruptionCounter(),
		trackDelay: createDelayTracker(triggers),
	};
}

// Gives the function that counts each time a trigger is interrupted
function createInterruptionCounter(): (trigger: string) => void {
	const meter = metrics.getMeter("worker");
	const interruptions = meter.createCounter(
		"colada.worker.trigger.interruptions",
		{
			description:
				"Times a trigger was interrupted by a failure of its view or its engine, and subscribed again",
		},
	);
	return (trigger) => {
		interruptions.add(1, { trigger });
	};
}

// Gives the function that wraps a trigger's batches, to keep how far behind it is as it works through them
function createDelayTracker(triggers: string[]) {
	const meter = metrics.getMeter("worker");
	const delay = meter.createObservableGauge(
		"colada.worker.trigger.delay.milliseconds",
		{
			description:
				"The age of each trigger's last batch, or of the worker until it has one, in milliseconds. It's 0 while the trigger is up to date.",
			unit: "ms",
		},
	);

	// The time of the last batch each trigger was given, or when the worker started until its first one
	const started = Date.now();
	const times = new Map(triggers.map((trigger) => [trigger, started]));
	// The triggers that have finished their last batch, and are waiting for the next
	const upToDate = new Set<string>();
	delay.addCallback((result) => {
		const now = Date.now();
		for (const [trigger, time] of times) {
			// The database's clock can be ahead of the worker's
			const age = now - Math.min(now, time);
			result.observe(upToDate.has(trigger) ? 0 : age, { trigger });
		}
	});

	return async function* <T>(
		trigger: string,
		batches: AsyncIterable<Batch<T>>,
	): AsyncGenerator<Batch<T>> {
		try {
			for await (const batch of batches) {
				upToDate.delete(trigger);
				times.set(trigger, Number(batch.timestamp));
				yield batch;
				// Only reached once the trigger has finished the batch, and not if its job failed
				upToDate.add(trigger);
			}
		} catch (error) {
			// The view can have changed since the trigger's last batch
			upToDate.delete(trigger);
			throw error;
		}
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

function createRunCounter(type: string): CountRun {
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
	return async (labels, run) => {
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
