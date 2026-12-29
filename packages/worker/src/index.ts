// The worker, which runs an app's code. App code never imports it.
import type { Mutation } from "@tycoworks/colada";
import { connectTo, runService } from "@tycoworks/colada-common";
import { createDb } from "./db.ts";
import { serve } from "./restate.ts";
import { SETTINGS } from "./settings.ts";

// Serves the app's mutations under its name, on PORT
export async function start(
	name: string,
	mutations: Record<string, Mutation>,
): Promise<void> {
	await runService(SETTINGS, (settings) => {
		const db = createDb(connectTo(settings.CONNECTOR_URL));
		const engine = {
			port: settings.PORT,
			retentionDays: settings.RETENTION_DAYS,
		};
		return serve(engine, name, mutations, db);
	});
}
