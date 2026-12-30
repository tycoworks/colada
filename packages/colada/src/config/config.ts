// What an app runs on, which can be different everywhere it's installed
import type { Database } from "./database.ts";
import type { Engine } from "./engine.ts";
import type { Gateway } from "./gateway.ts";

export interface Config {
	// Holds the app's views
	database?: Database;
	// Calls the app's code
	engine?: Engine;
	// Serves the app's clients
	gateway?: Gateway;
}

export function config(definition: Config): Config {
	return definition;
}
