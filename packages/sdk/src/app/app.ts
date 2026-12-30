// What an app does, wherever it runs
import type { Mutation } from "./mutation.ts";
import type { Trigger } from "./trigger.ts";
import type { View } from "./view.ts";

export interface App {
	// The name of the app
	name: string;
	// What clients can reach, each under the name they use for it
	api: {
		// The views they can query, and the ones they can subscribe to
		queries?: Record<string, View>;
		subscriptions?: Record<string, View>;
		// The mutations they can call
		mutations?: Record<string, Mutation>;
	};
	// What runs when a view changes, each under a name of its own
	triggers?: Record<string, Trigger>;
}

export function app(definition: App): App {
	return definition;
}
