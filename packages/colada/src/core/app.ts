// An app: the views it lets clients read, the mutations it lets them call, and the database that holds the views
import type { AnyPgView } from "drizzle-orm/pg-core";
import type { Database } from "./database.ts";
import type { Mutation } from "./mutation.ts";

// A view that the database already has, as Drizzle describes it
export type View = AnyPgView<{ existing: true }>;

export interface App {
	// The database that holds the views. Without one, the app has no connector or gateway.
	database?: Database;
	// The views clients can query, and the ones they can subscribe to, each under the name they read it by
	queries?: Record<string, View>;
	subscriptions?: Record<string, View>;
	// The port that the worker, which runs the mutations, listens on. Without one, the app has no worker.
	port?: number;
	// The mutations clients can call, each under the name they call it by
	mutations?: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
