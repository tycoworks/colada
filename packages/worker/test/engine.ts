// A stand-in for Restate, which keeps everything in memory. It runs a job that fails again, as Restate does, but gives up
// after a few tries, so that a test can fail.
import type { Engine, Job, JobContext } from "../src/core/engine.ts";

const MAX_TRIES = 3;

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
	let saved = new Map<string, unknown>();
	async function tryJob(job: Job, input: unknown): Promise<unknown> {
		// A job that runs again sees what was saved before its first try
		const state = new Map(saved);
		const ctx: JobContext = {
			queue: name,
			get: (key) => Promise.resolve(state.get(key)),
			set: (key, value) => {
				state.set(key, value);
			},
		};
		const result = await job(ctx, input);
		saved = state;
		return result;
	}
	async function runJob(job: Job, input: unknown, tries = 1): Promise<unknown> {
		try {
			return await tryJob(job, input);
		} catch (error) {
			if (tries === MAX_TRIES) {
				throw error;
			}
			return runJob(job, input, tries + 1);
		}
	}
	let last: Promise<unknown> = Promise.resolve();
	return (job, input) => {
		// Waits for the last job, whether or not it worked
		last = Promise.allSettled([last]).then(() => runJob(job, input));
		return last;
	};
}
