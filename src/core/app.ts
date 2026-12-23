// An app, which runs with the config it's given, and exposes the reads and operations it names and
// nothing else
import type { PgTable, PgView } from "drizzle-orm/pg-core";
import type { Config } from "../config.ts";
import type { Workflow } from "./workflow.ts";

// Something a client can do to a workflow's rows: insert a row, which starts its workflow, or set a
// row's status
export type Operation = { insert: Workflow } | { update: Workflow };

// A Drizzle table or view a client reads, as a query and as a subscription
interface Read {
	read: PgTable | PgView;
}

export function read(source: Read["read"]): Read {
	return { read: source };
}

// The app's config, and each read and operation clients can use, under the name given
export interface App {
	config: Config;
	exposed: Record<string, Read | Operation>;
}

export function app(config: Config, exposed: App["exposed"]): App {
	return { config, exposed };
}
