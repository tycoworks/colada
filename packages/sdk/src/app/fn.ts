import type { Context } from "./context.ts";

/** Code that runs when a client calls it */
export interface Fn {
	/** Runs on each call, and again from the top if it throws. What it returns goes back to the client as JSON. */
	handler(ctx: Context): unknown;
}

/** Describes a function */
export function fn(definition: Fn): Fn {
	return definition;
}
