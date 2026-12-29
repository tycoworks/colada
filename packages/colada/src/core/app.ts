// What an app does, wherever it runs
import type { AnyPgView } from "drizzle-orm/pg-core";
import type { Mutation } from "./mutation.ts";

// A view that the database already has, as Drizzle describes it
export type View = AnyPgView<{ existing: true }>;

export interface App {
	// The views clients can query, and the ones they can subscribe to, each under the name they read it by
	queries?: Record<string, View>;
	subscriptions?: Record<string, View>;
	// The mutations clients can call, each under the name they call it by
	mutations?: Record<string, Mutation>;
}

export function app(definition: App): App {
	return definition;
}
