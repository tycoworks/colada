// The worker, which runs an app's code. App code never imports it.
import { connectTo, runService } from "@tycoworks/colada-common";
import type { App, Db, Fn } from "@tycoworks/colada-sdk";
import type { Job } from "./core/engine.ts";
import { fn } from "./core/fn.ts";
import { createDb } from "./core/query.ts";
import { countFunctions, countQueries } from "./metrics.ts";
import { serveOnRestate } from "./platforms/restate.ts";
import { SETTINGS, toEngine } from "./settings.ts";

// Runs the app's functions under its name
export async function start(app: App): Promise<void> {
	await runService(SETTINGS, async (settings) => {
		const connector = connectTo(settings.CONNECTOR_URL);
		const db = createDb(countQueries(connector));
		const functions = countFunctions(app.api.functions ?? {});
		return serveOnRestate(toEngine(settings), app.name, toJobs(functions, db));
	});
}

// The app's functions, each ready for the engine to run, by its name
function toJobs(functions: Record<string, Fn>, db: Db): Record<string, Job> {
	return Object.fromEntries(
		Object.entries(functions).map(([name, definition]) => [
			name,
			{
				args: definition.args ?? {},
				private: definition.private ?? false,
				run: (args) => fn(definition, db, args),
			},
		]),
	);
}
