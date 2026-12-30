// Counts each run of the app's code, and each subscription that fails, for Prometheus to read. A run that fails is run
// again, and that's a run of its own.
import { metrics } from "@opentelemetry/api";
import { createTimer } from "@tycoworks/colada-common";

// Runs something, and counts it under a name
export type CountRun = <T>(name: string, run: () => Promise<T>) => Promise<T>;

// Whether the error that ended a run means that it failed
type IsFailure = (error: unknown) => boolean;

export function createMutationCounter(isFailure: IsFailure): CountRun {
	return createRunCounter("mutation", isFailure);
}

export function createTriggerCounter(isFailure: IsFailure): CountRun {
	return createRunCounter("trigger", isFailure);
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

function createRunCounter(type: string, isFailure: IsFailure): CountRun {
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
			if (isFailure(error)) {
				failures.add(1, labels);
			}
			throw error;
		} finally {
			running.add(-1, labels);
		}
	};
}
