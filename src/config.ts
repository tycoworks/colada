// An app's config: the file that holds its data model, and the adapter for each database, with its
// settings. The app passes it to app().
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pulled } from "./build/pull.ts";

// A database, through its adapter: a Drizzle database on it, for the app's statements, and what colada
// pull reads from it
export interface Database {
	connect: () => NodePgDatabase;
	pull: () => Promise<Pulled>;
}

export interface Config {
	// The Drizzle schema file, with the app's tables, views, and relations, as drizzle.config.ts names it
	schema: string;
	primary: Database;
	replica: Database;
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
