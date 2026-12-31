import type { Database } from "./database.ts";
import type { Engine } from "./engine.ts";
import type { Gateway } from "./gateway.ts";

/** An app's settings */
export interface Config {
	/** Holds the app's views */
	database?: Database;
	/** Calls the app's code */
	engine?: Engine;
	/** Serves the app's clients */
	gateway?: Gateway;
}

/** Describes an app's settings */
export function config(definition: Config): Config {
	return definition;
}
