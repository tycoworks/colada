// An app's config, in its colada.config.ts: the adapter for each database, with its settings. The CLI
// reads it.
import type { Database } from "./build/pull.ts";

export interface Config {
	primary: Database;
	replica: Database;
}

export function defineConfig(config: Config): Config {
	return config;
}

// An environment variable's value, for a config to pass to an adapter. It fails, by name, if the
// variable isn't set.
export function env(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} isn't set`);
	return value;
}
