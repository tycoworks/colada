// What the core needs from each system an app runs on. An adapter implements one of these for a
// system, such as Postgres or Materialize. The app's colada.config.ts names the adapters and passes
// them their settings.
import type * as pgCore from "drizzle-orm/pg-core";

// A view's column: its name, the drizzle-orm/pg-core builder for its type, which TypeScript checks
// Drizzle has, the options that builder takes, and whether it can be null
export interface Column {
	name: string;
	builder: keyof typeof pgCore;
	options?: Record<string, string | boolean>;
	notNull: boolean;
}

export interface View {
	name: string;
	columns: Column[];
}

// What `colada pull` gets from a database. code is Drizzle code a tool already wrote, such as
// drizzle-kit for Postgres. views are views colada writes as Drizzle code itself. copies are the tables
// it copies from another database, each by the name it has there.
export interface Pulled {
	code: string;
	views: View[];
	enums: Record<string, string[]>;
	copies: Record<string, string>;
}

// The database the app's rows live in, such as Postgres
export interface RecordDatabase {
	pull: () => Promise<Pulled>;
}

// A replica of the record that also keeps views over it up to date as it changes, such as Materialize
export interface Replica {
	pull: () => Promise<Pulled>;
}

// An app's config: the adapter for each system it runs on
export interface Config {
	record: RecordDatabase;
	replica: Replica;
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
