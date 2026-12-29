// The worker, which runs an app's code. App code never imports it.
import type { App } from "@tycoworks/colada";
import { connectTo, runService } from "@tycoworks/colada-common";
import { createDb } from "./db.ts";
import { sendTo, serve } from "./restate.ts";
import { SETTINGS, toEngine } from "./settings.ts";
import { startTriggers } from "./triggers.ts";

// Runs the app's mutations and triggers under its name
export async function start(name: string, app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const mutations = app.api.mutations ?? {};
		const triggers = app.triggers ?? {};
		const engine = toEngine(settings);
		const connector = connectTo(settings.CONNECTOR_URL);
		const db = createDb(connector);
		// The engine calls the worker to run the app's code
		const stopServing = await serve(engine, name, mutations, triggers, db);
		// Each batch of changes goes to the engine, which saves it, and then calls the worker to run the trigger
		const send = sendTo(engine, name);
		const stopTriggers = startTriggers(triggers, connector, send);
		return () => {
			stopTriggers();
			stopServing();
		};
	});
}
