// Counts each run of the app's code, and each query, for Prometheus to read. A run of the app's code that fails is run
// again, and that's a run of its own. A query that fails isn't run again by itself.
import { metrics, type Attributes } from "@opentelemetry/api";
import { createTimer, type Connector } from "@tycoworks/colada-common";
import type { Fn } from "@tycoworks/colada-sdk";

// Runs something, and counts it with these labels
type CountRun = <T>(labels: Attributes, run: () => Promise<T>) => Promise<T>;

// The same functions, with each run counted
export function countFunctions(
	functions: Record<string, Fn>,
): Record<string, Fn> {
	const countRun = createRunCounter("function");
	return Object.fromEntries(
		Object.entries(functions).map(([name, fn]) => [
			name,
			{
				...fn,
				handler: (ctx, args) =>
					countRun({ function: name }, async () => await fn.handler(ctx, args)),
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
