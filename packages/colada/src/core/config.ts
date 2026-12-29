// What an app runs on, which can be different everywhere it's installed
import type { Database } from "./database.ts";
import type { Engine } from "./engine.ts";

export interface Config {
	// The database that holds the views. Without one, the app has no connector or gateway.
	database?: Database;
	// What calls the app's code. Without one, the app has no worker.
	engine?: Engine;
}

export function config(definition: Config): Config {
	return definition;
}
