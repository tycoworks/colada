// What an app does, wherever it runs
import type { AnyPgView } from "drizzle-orm/pg-core";
import type { Mutation } from "./mutation.ts";

// A view that the database already has, as Drizzle describes it
export type View = AnyPgView<{ existing: true }>;

export interface App {
	// What clients can reach, each under the name they use for it
	api: {
		// The views they can query, and the ones they can subscribe to
		queries?: Record<string, View>;
		subscriptions?: Record<string, View>;
		// The mutations they can call
		mutations?: Record<string, Mutation>;
	};
}

export function app(definition: App): App {
	return definition;
}
