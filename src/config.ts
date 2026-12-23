// An app's config, in its colada.config.ts: the file that holds its data model, and the adapter for
// each database, with its settings. The CLI reads it.
import type { Database } from "./build/pull.ts";

export interface Config {
	// The Drizzle schema file, with the app's tables, views, and relations, as drizzle.config.ts names it
	schema: string;
	primary: Database;
	replica: Database;
}

export function defineConfig(config: Config): Config {
	return config;
}

// A setting an adapter takes: its value, or what env() gives, which reads the value when the adapter
// needs it
export type Setting = string | (() => string);

export function valueOf(setting: Setting): string {
	return typeof setting === "function" ? setting() : setting;
}

// An environment variable, read only when an adapter needs it, so a command that doesn't, such as
// colada build, runs without it. It fails, by name, if the variable isn't set.
export function env(name: string): () => string {
	return () => {
		const value = process.env[name];
		if (!value) throw new Error(`${name} isn't set`);
		return value;
	};
}
