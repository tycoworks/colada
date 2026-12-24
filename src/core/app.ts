// An app: the mutations a worker serves for it
import type { Mutation } from "./mutation.ts";

export interface App {
	// The port the worker listens on, for Restate
	port: number;
	// Each mutation, under the name a client calls it by
	mutations: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
