// The worker's settings, which its chart writes as environment variables
import { CONNECTOR_CLIENT, SERVICE } from "@tycoworks/colada-common";
import { z } from "zod";

export const SETTINGS = SERVICE.extend({
	...CONNECTOR_CLIENT.shape,
	RESTATE_URL: z.url(),
	RETENTION_DAYS: z.coerce.number().int().positive(),
});
