import type { Database } from "../config/database.ts";

/** Uses Materialize as the app's database */
export function materialize(settings: Database): Database {
	return settings;
}
