// What we need from a durable execution platform, which gets work done even if something crashes halfway through

// What goes in and out of a job can be any plain value, such as a date or a row
export interface Engine {
	// Puts a job in a queue, and waits for its result
	run(
		queue: string,
		job: string,
		input: unknown,
		signal: AbortSignal,
	): Promise<unknown>;
	// Shuts down, but lets the jobs that are already running finish
	stop(): void;
}

// The code for one job. If it fails or the worker crashes, the platform tries it again.
export type Job = (ctx: JobContext, input: unknown) => Promise<unknown>;

// What a job can use while it runs
export interface JobContext {
	// The name of the queue it's in
	queue: string;
	// Reads something that an earlier job in the same queue saved
	get(name: string): Promise<unknown>;
	// Saves something for the next job
	set(name: string, value: unknown): void;
}
