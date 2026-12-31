// The worker's settings, which its chart writes as environment variables
import { CONNECTOR_CLIENT, SERVICE } from "@tycoworks/colada-common";
import type { Engine } from "@tycoworks/colada-sdk";
import { z } from "zod";

export const SETTINGS = SERVICE.extend({
	...CONNECTOR_CLIENT.shape,
	RETENTION_DAYS: z.coerce.number().int().positive(),
	HANDLER_TIMEOUT_MS: z.coerce.number().int().positive(),
});

// The engine's settings, under the names the app's config gives them
export function toEngine(settings: z.infer<typeof SETTINGS>): Engine {
	return {
		port: settings.PORT,
		retentionDays: settings.RETENTION_DAYS,
		handlerTimeoutMs: settings.HANDLER_TIMEOUT_MS,
	};
}
