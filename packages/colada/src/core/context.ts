// What an app's code can use while it runs
import type { Db } from "./db.ts";

export interface Context {
	db: Db;
}
