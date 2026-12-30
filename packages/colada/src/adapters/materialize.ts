// Materialize, as an app's database
import type { Database } from "../config/database.ts";

export function materialize(settings: Database): Database {
	return settings;
}
