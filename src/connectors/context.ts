// What a handler gets while it runs: its key, and steps whose results are recorded. Restate runs them
// today, and nothing outside this folder calls Restate for them.
import * as restate from "@restatedev/restate-sdk";

export interface Context {
	// The key the handler runs under, such as the instrument a check is for
	key: string;
	// Runs fn once and records its result. A retry gets the recorded result, and fn doesn't run again.
	step: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
}

export function context(ctx: restate.ObjectContext): Context {
	return { key: ctx.key, step: (name, fn) => ctx.run(name, fn) };
}

// Ends the handler for good, with the reason. It isn't retried.
export function fail(reason: string): never {
	throw new restate.TerminalError(reason);
}

// Whether an error ended the handler for good: a failure, or the call being cancelled
export function isFailure(error: unknown): boolean {
	return error instanceof restate.TerminalError;
}
