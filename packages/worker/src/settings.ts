// The worker's settings, which its chart writes as environment variables
import type { Engine } from "@tycoworks/colada";
import { CONNECTOR_CLIENT, SERVICE } from "@tycoworks/colada-common";
import { z } from "zod";

export const SETTINGS = SERVICE.extend({
	...CONNECTOR_CLIENT.shape,
	RESTATE_URL: z.url(),
	RETENTION_DAYS: z.coerce.number().int().positive(),
	// An app with no triggers gets 0, which nothing reads
	HEARTBEAT_MS: z.coerce.number().int().nonnegative(),
});

// The engine's settings, under the names the app's config gives them
export function toEngine(settings: z.infer<typeof SETTINGS>): Engine {
	return {
		url: settings.RESTATE_URL,
		port: settings.PORT,
		retentionDays: settings.RETENTION_DAYS,
	};
}
