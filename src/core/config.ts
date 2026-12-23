// An app's config: the file that holds its data model, and the adapter for each database, with its
// settings. The app passes it to app().
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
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

// What pull gets from a database. code is Drizzle code a tool already wrote, such as drizzle-kit for
// Postgres. views are views colada writes as Drizzle code itself. copies are the tables it copies from
// another database, each by the name it has there.
export interface Pulled {
	code: string;
	views: View[];
	enums: Record<string, string[]>;
	copies: Record<string, string>;
}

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
