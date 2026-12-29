// What an app runs on, which can be different everywhere it's installed
import type { Database } from "./database.ts";

export interface Config {
	// The database that holds the views. Without one, the app has no connector or gateway.
	database?: Database;
	// The port that the worker, which runs the app's code, listens on. Without one, the app has no worker.
	port?: number;
}

export function config(definition: Config): Config {
	return definition;
}
