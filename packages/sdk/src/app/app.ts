import type { Fn } from "./fn.ts";
import type { View } from "./view.ts";

/** What an app is called, and what it does */
export interface App {
	/** The name of the app */
	name: string;
	/** Exposes views and functions to clients, each under its own name */
	api: {
		/** The views clients can query */
		queries?: Record<string, View>;
		/** The views clients can subscribe to */
		subscriptions?: Record<string, View>;
		/** The app's functions */
		functions?: Record<string, Fn>;
	};
}

/** Describes an app */
export function app(definition: App): App {
	return definition;
}
