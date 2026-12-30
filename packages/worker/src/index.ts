// The worker, which runs an app's code. App code never imports it.
import { connectTo, runService } from "@tycoworks/colada-common";
import type { App, Db, Mutation } from "@tycoworks/colada-sdk";
import { startTriggers, toJobs } from "./app/triggers.ts";
import { mutation } from "./core/mutation.ts";
import { query } from "./core/query.ts";
import {
	countMutations,
	countQueries,
	countTriggers,
	createSubscriptionMetrics,
} from "./metrics.ts";
import { connectToRestate } from "./platforms/restate.ts";
import { SETTINGS, toEngine } from "./settings.ts";

// Runs the app's mutations and triggers under its name
export async function start(name: string, app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const connector = connectTo(settings.CONNECTOR_URL);
		const db: Db = { query: countQueries((view) => query(connector, view)) };
		const mutations = countMutations(app.api.mutations ?? {});
		const triggers = countTriggers(app.triggers ?? {});
		const engine = await connectToRestate(
			toEngine(settings),
			name,
			toFunctions(mutations, db),
			toJobs(triggers, db),
		);
		const stopTriggers = startTriggers(
			triggers,
			connector,
			engine,
			settings.HEARTBEAT_MS,
			createSubscriptionMetrics(Object.keys(triggers)),
		);
		return () => {
			stopTriggers();
			engine.stop();
		};
	});
}

// The app's mutations, each as a function that the engine can call by its name
function toFunctions(
	mutations: Record<string, Mutation>,
	db: Db,
): Record<string, () => Promise<unknown>> {
	return Object.fromEntries(
		Object.entries(mutations).map(([name, definition]) => [
			name,
			() => mutation(definition, db),
		]),
	);
}
