// An app: the mutations a worker serves for it, and the database it reads
import type { Database } from "./database.ts";
import type { Mutation } from "./mutation.ts";

export interface App {
	// The port the worker listens on, for Restate
	port: number;
	// Without one, the chart has no connector
	database?: Database;
	// Each mutation, under the name a client calls it by
	mutations: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
