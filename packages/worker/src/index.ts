// The worker, which runs an app's code. App code never imports it.
import type { App } from "@tycoworks/colada";
import { connectTo, runService } from "@tycoworks/colada-common";
import { createDb } from "./db.ts";
import { connectToEngine } from "./restate/index.ts";
import { SETTINGS, toEngine } from "./settings.ts";
import { startTriggers } from "./subscriptions.ts";

// Runs the app's mutations and triggers under its name
export async function start(name: string, app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const mutations = app.api.mutations ?? {};
		const triggers = app.triggers ?? {};
		const connector = connectTo(settings.CONNECTOR_URL);
		const db = createDb(connector);
		const engine = await connectToEngine(
			toEngine(settings),
			name,
			mutations,
			triggers,
			db,
		);
		const stopTriggers = startTriggers(triggers, db, engine);
		return () => {
			stopTriggers();
			engine.stop();
		};
	});
}
