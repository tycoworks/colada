// A mutation: a function a client calls, which the worker runs on Restate
import type { Context } from "./context.ts";

export interface Mutation {
	// What it returns goes back to the client
	handler: (ctx: Context) => unknown;
}

export function mutation(definition: Mutation): Mutation {
	return definition;
}
