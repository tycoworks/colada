// Counts the runs of each mutation, for Prometheus to read. One that fails is run again, and each of those is a run of
// its own.
import { metrics } from "@opentelemetry/api";
import { createTimer } from "@tycoworks/colada-common";

// Gives the function that does a run and counts it. A run can end with an error that isn't a failure.
export function createRunCounter(isFailure: (error: unknown) => boolean) {
	const meter = metrics.getMeter("worker");
	const startRun = createTimer(
		meter,
		"colada.worker.mutation.duration.milliseconds",
		"How long each run of a mutation that worked took, in milliseconds",
	);
	const running = meter.createUpDownCounter("colada.worker.mutation.running", {
		description: "Mutations that are running",
	});
	const failures = meter.createCounter("colada.worker.mutation.failures", {
		description: "Runs of a mutation that failed",
	});
	return async (mutation: string, run: () => Promise<void>): Promise<void> => {
		const labels = { mutation };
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
