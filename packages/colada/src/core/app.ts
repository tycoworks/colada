// An app: the views it lets clients read, and the database that holds them
import type { AnyPgView } from "drizzle-orm/pg-core";
import type { Database } from "./database.ts";

// A view that the database already has, as Drizzle describes it
export type View = AnyPgView<{ existing: true }>;

export interface App {
	// The database that holds the views. Without one, the chart has no connector or gateway.
	database?: Database;
	// The views clients can query, and the ones they can subscribe to, each under the name they read it by
	queries?: Record<string, View>;
	subscriptions?: Record<string, View>;
	// Apps can't have mutations yet, so they don't need a port for the worker that runs them either
	// port: number;
	// mutations: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
