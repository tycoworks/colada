import type { PgRemoteDatabase } from "drizzle-orm/pg-proxy";

/** What an app's code can do with its database, with Drizzle's own calls */
export type Db = Pick<
	PgRemoteDatabase,
	"select" | "selectDistinct" | "selectDistinctOn" | "with" | "$with" | "$count"
>;
