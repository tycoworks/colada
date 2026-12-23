// The core's context for work, from Restate's: its key, and steps Restate records
import * as restate from "@restatedev/restate-sdk";
import type { Context } from "../../core/index.ts";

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
