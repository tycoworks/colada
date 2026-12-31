import type { PgRemoteDatabase } from "drizzle-orm/pg-proxy";

/** Reads the app's database, with Drizzle's own queries */
export type Db = Pick<
	PgRemoteDatabase,
	"select" | "selectDistinct" | "selectDistinctOn" | "with" | "$with" | "$count"
>;
