// An app: the views it lets clients read, the mutations it lets them call, and the database it reads
import type { PgView } from "drizzle-orm/pg-core";
import type { Database } from "./database.ts";
import type { Mutation } from "./mutation.ts";

// A view that the database already has, as Drizzle describes it
export type View = PgView<string, true>;

export interface App {
	// The port the worker listens on, for Restate
	port: number;
	// The database that holds the views. Without one, the chart has no connector.
	database?: Database;
	// The views clients can query, and the ones they can subscribe to, each under the name they read it by
	queries?: Record<string, View>;
	subscriptions?: Record<string, View>;
	// Each mutation, under the name a client calls it by
	mutations: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
