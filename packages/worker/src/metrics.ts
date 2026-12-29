// Counts each run of the app's code, for Prometheus to read. One that fails is run again, and that's a run of its own.
import { metrics } from "@opentelemetry/api";
import { createTimer } from "@tycoworks/colada-common";

// Runs something, and counts it under a name
export type CountRun = (
	name: string,
	run: () => Promise<void>,
) => Promise<void>;

// Whether the error that ended a run means that it failed
type IsFailure = (error: unknown) => boolean;

export function createMutationCounter(isFailure: IsFailure): CountRun {
	return createRunCounter("mutation", isFailure);
}

export function createTriggerCounter(isFailure: IsFailure): CountRun {
	return createRunCounter("trigger", isFailure);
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
			await run();
			stop(labels);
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
