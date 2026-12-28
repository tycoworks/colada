// Counts the runs of each mutation, for Prometheus to read. Restate runs one again when it fails, and each of those is a
// run of its own.
import { metrics } from "@opentelemetry/api";
import { internal, type HooksProvider } from "@restatedev/restate-sdk";
import { createTimer } from "@tycoworks/colada-common";

// Gives the hook that Restate's SDK wraps around each run
export function countRuns(): HooksProvider {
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
	return ({ request }) => ({
		interceptor: {
			handler: async (run) => {
				const labels = { mutation: request.target.handler };
				const stop = startRun();
				running.add(1, labels);
				try {
					await run();
					stop(labels);
				} catch (error) {
					// Restate also ends a run this way when it pauses one, or loses its connection
					if (!internal.isSuspendedError(error)) {
						failures.add(1, labels);
					}
					throw error;
				} finally {
					running.add(-1, labels);
				}
			},
		},
	});
}
