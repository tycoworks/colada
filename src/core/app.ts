// An app: the mutations a worker serves for it
import type { Mutation } from "./mutation.ts";

export interface App {
	// Each mutation, under the name a client calls it by
	mutations: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
