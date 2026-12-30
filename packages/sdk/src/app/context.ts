import type { Db } from "./db.ts";

/** What a handler can use while it runs */
export interface Context {
	/** The app's database */
	db: Db;
}
