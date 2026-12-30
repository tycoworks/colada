// The worker, which runs an app's code. App code never imports it.
import type { App, Db, Mutation } from "@tycoworks/colada";
import { connectTo, runService } from "@tycoworks/colada-common";
import { mutation } from "./core/mutation.ts";
import { query } from "./core/query.ts";
import { createMutationCounter } from "./metrics.ts";
import { connectToEngine } from "./restate/index.ts";
import { SETTINGS, toEngine } from "./settings.ts";
import { startTriggers } from "./subscriptions.ts";

// Runs the app's mutations and triggers under its name
export async function start(name: string, app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const connector = connectTo(settings.CONNECTOR_URL);
		const db: Db = { query: (view) => query(connector, view) };
		const mutations = toFunctions(app.api.mutations ?? {}, db);
		const triggers = app.triggers ?? {};
		const engine = await connectToEngine(
			toEngine(settings),
			name,
			mutations,
			triggers,
			db,
		);
		const stopTriggers = startTriggers(triggers, connector, engine);
		return () => {
			stopTriggers();
			engine.stop();
		};
	});
}

// The app's mutations, each as a function that the engine can call by its name. Each run is counted.
function toFunctions(
	mutations: Record<string, Mutation>,
	db: Db,
): Record<string, () => Promise<unknown>> {
	const countRun = createMutationCounter();
	return Object.fromEntries(
		Object.entries(mutations).map(([name, definition]) => [
			name,
			() => countRun(name, () => mutation(definition, db)),
		]),
	);
}
