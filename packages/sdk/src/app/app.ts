import type { Mutation } from "./mutation.ts";
import type { Trigger } from "./trigger.ts";
import type { View } from "./view.ts";

/** What an app is called, and what it does */
export interface App {
	/** The name of the app */
	name: string;
	/** What clients can reach, each under the name they use for it */
	api: {
		/** The views clients can query */
		queries?: Record<string, View>;
		/** The views clients can subscribe to */
		subscriptions?: Record<string, View>;
		/** The mutations clients can call */
		mutations?: Record<string, Mutation>;
	};
	/** What runs when a view changes, each under a name of its own. One that's renamed starts again from now. */
	triggers?: Record<string, Trigger>;
}

/** Describes an app */
export function app(definition: App): App {
	return definition;
}
