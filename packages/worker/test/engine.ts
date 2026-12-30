// A stand-in for Restate, which keeps everything in memory. It doesn't run a job again if it fails.
import type { Engine, Job, JobContext } from "../src/core/engine.ts";

type RunJob = (job: Job, input: unknown) => Promise<unknown>;

export function createEngine(jobs: Record<string, Job>): Engine {
	const queues = new Map<string, RunJob>();
	return {
		run(name, job, input) {
			const runJob = queues.getOrInsertComputed(name, createQueue);
			// A job gets a copy, as it does from Restate, which has to write its input down
			return runJob(jobs[job], structuredClone(input));
		},
		stop() {
			// There's nothing to shut down
		},
	};
}

// Runs a queue's jobs one at a time, and keeps what they save
function createQueue(name: string): RunJob {
	const saved = new Map<string, unknown>();
	const ctx: JobContext = {
		queue: name,
		get: (key) => Promise.resolve(saved.get(key)),
		set: (key, value) => {
			saved.set(key, value);
		},
	};
	let last: Promise<unknown> = Promise.resolve();
	return (job, input) => {
		// Waits for the last job, whether or not it worked
		last = Promise.allSettled([last]).then(() => job(ctx, input));
		return last;
	};
}
