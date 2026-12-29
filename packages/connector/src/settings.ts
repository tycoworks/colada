// The connector's settings, which its chart writes as environment variables
import { PORT, SERVICE } from "@tycoworks/colada-common";
import { z } from "zod";
import type { DatabaseSettings } from "./database/connections.ts";

const LIMIT = z.coerce.number().int().positive();

export const SETTINGS = SERVICE.extend({
	DATABASE_HOST: z.string(),
	DATABASE_PORT: PORT,
	DATABASE_USER: z.string(),
	DATABASE_PASSWORD: z.string(),
	DATABASE_NAME: z.string(),
	DATABASE_MAX_QUERIES: LIMIT,
	DATABASE_MAX_SUBSCRIPTIONS: LIMIT,
	DATABASE_CONNECTION_TIMEOUT_MS: LIMIT,
});

// The database's settings, under the names its own code gives them
export function toDatabase(
	settings: z.infer<typeof SETTINGS>,
): DatabaseSettings {
	return {
		host: settings.DATABASE_HOST,
		port: settings.DATABASE_PORT,
		user: settings.DATABASE_USER,
		password: settings.DATABASE_PASSWORD,
		name: settings.DATABASE_NAME,
		maxQueries: settings.DATABASE_MAX_QUERIES,
		maxSubscriptions: settings.DATABASE_MAX_SUBSCRIPTIONS,
		connectionTimeoutMs: settings.DATABASE_CONNECTION_TIMEOUT_MS,
	};
}
