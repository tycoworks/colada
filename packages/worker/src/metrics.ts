// Counts each run of the app's code, and each subscription that fails, for Prometheus to read. A run that fails is run
// again, and that's a run of its own.
import { metrics } from "@opentelemetry/api";
import type { Mutation, Trigger } from "@tycoworks/colada";
import { createTimer } from "@tycoworks/colada-common";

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

// The same triggers, with each run counted
export function countTriggers(
	triggers: Record<string, Trigger>,
): Record<string, Trigger> {
	const countRun = createRunCounter("trigger");
	return Object.fromEntries(
		Object.entries(triggers).map(([name, trigger]) => [
			name,
			{
				...trigger,
				handler: (ctx, changes) =>
					countRun(name, async () => await trigger.handler(ctx, changes)),
			},
		]),
	);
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

function createRunCounter(type: string): CountRun {
	const meter = metrics.getMeter("worker");
	const startRun = createTimer(
		meter,
		`colada.worker.${type}.duration.milliseconds`,
		`How long each run of a ${type} that worked took, in milliseconds`,
	);
	const running = meter.createUpDownCounter(`colada.worker.${type}.running`, {
		description: `Running ${type}s`,
	});
	const failures = meter.createCounter(`colada.worker.${type}.failures`, {
		description: `Runs of a ${type} that failed`,
	});
	return async (name, run) => {
		const labels = { [type]: name };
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
