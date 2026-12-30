import type { Database } from "./database.ts";
import type { Engine } from "./engine.ts";
import type { Gateway } from "./gateway.ts";
import type { Triggers } from "./triggers.ts";

/** What an app runs on */
export interface Config {
	/** Holds the app's views */
	database?: Database;
	/** Calls the app's code */
	engine?: Engine;
	/** Serves the app's clients */
	gateway?: Gateway;
	/** How the app's triggers follow their views */
	triggers?: Triggers;
}

/** Describes what an app runs on */
export function config(definition: Config): Config {
	return definition;
}
