// An app's config: the file that holds its data model, and the adapter for each database, with its
// settings. The app passes it to app().
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgAsyncWithReplicas } from "drizzle-orm/pg-core";
import type { App } from "./app.ts";

// A database, through its adapter, which gives a Drizzle database on it for the app's statements
export interface Database {
	connect: () => NodePgDatabase;
}

// The app's Drizzle database. Statements go to the primary, and db.$replica reads the replica's views.
export type Db = PgAsyncWithReplicas<NodePgDatabase>;

// A durable execution engine, through its adapter, which serves an app's mutations, queues, and timers
export interface Engine {
	serve: (app: App, db: Db) => Promise<void>;
}

export interface Config {
	// The Drizzle schema file, with the app's tables, views, and relations, as drizzle.config.ts names it
	schema: string;
	primary: Database;
	replica: Database;
	engine: Engine;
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
