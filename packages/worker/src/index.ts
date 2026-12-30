// The worker, which runs an app's code. App code never imports it.
import { connectTo, runService } from "@tycoworks/colada-common";
import type { App, Db, Fn } from "@tycoworks/colada-sdk";
import { startTriggers, toJobs } from "./app/triggers.ts";
import { fn } from "./core/fn.ts";
import { createDb } from "./core/query.ts";
import {
	countFunctions,
	countQueries,
	countTriggers,
	createSubscriptionMetrics,
} from "./metrics.ts";
import { connectToRestate } from "./platforms/restate.ts";
import { SETTINGS, toEngine } from "./settings.ts";

// Runs the app's functions and triggers under its name
export async function start(app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const connector = connectTo(settings.CONNECTOR_URL);
		const db = createDb(countQueries(connector));
		const functions = countFunctions(app.api.functions ?? {});
		const triggers = countTriggers(app.triggers ?? {});
		const engine = await connectToRestate(
			toEngine(settings),
			app.name,
			toHandlers(functions, db),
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

// The app's functions, each as the engine calls it, by its name
function toHandlers(
	functions: Record<string, Fn>,
	db: Db,
): Record<string, () => Promise<unknown>> {
	return Object.fromEntries(
		Object.entries(functions).map(([name, definition]) => [
			name,
			() => fn(definition, db),
		]),
	);
}
