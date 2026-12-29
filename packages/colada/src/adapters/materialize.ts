// Materialize, as an app's database
import type { Database } from "../core/database.ts";

export function materialize(settings: Database): Database {
	return settings;
}
