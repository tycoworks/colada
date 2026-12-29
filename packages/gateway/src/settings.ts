// The gateway's settings, which its chart writes as environment variables
import { CONNECTOR_CLIENT, SERVICE } from "@tycoworks/colada-common";
import { z } from "zod";

export const SETTINGS = SERVICE.extend({
	...CONNECTOR_CLIENT.shape,
	// Where the app's schema.yaml is
	SCHEMA_PATH: z.string(),
	// Whether to serve GraphiQL
	UI: z.stringbool(),
});
