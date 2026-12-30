// A mutation: code that runs when a client calls it
import type { Context } from "./context.ts";

export interface Mutation {
	// What it returns goes back to the client
	handler(ctx: Context): unknown;
}

export function mutation(definition: Mutation): Mutation {
	return definition;
}
