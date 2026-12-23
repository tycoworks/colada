// An app, which runs with the config it's given, and exposes what its sections name and nothing else
import type { PgTable, PgView } from "drizzle-orm/pg-core";
import type { Config } from "./config.ts";
import type { Workflow } from "./workflow.ts";

// Something a client can do to a workflow's rows: insert a row, which starts its workflow, or set a
// row's status
export type Operation = { insert: Workflow } | { update: Workflow };

// A Drizzle table or view that clients read
export type Source = PgTable | PgView;

// What clients can use, each under the name given: the tables and views they query, those they subscribe
// to, and the mutations they call
export interface Sections {
	queries: Record<string, Source>;
	subscriptions: Record<string, Source>;
	mutations: Record<string, Operation>;
}

// The app's config, and its sections
export interface App extends Sections {
	config: Config;
}

export function app(config: Config, sections: Sections): App {
	return { config, ...sections };
}
