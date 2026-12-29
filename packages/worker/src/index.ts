// The worker, which runs an app's code. App code never imports it.
import type { Mutation } from "@tycoworks/colada";
import { connectTo, env, runService } from "@tycoworks/colada-common";
import { createDb } from "./db.ts";
import { serve } from "./restate.ts";

// Serves the app's mutations under its name, on PORT
export async function start(
	name: string,
	mutations: Record<string, Mutation>,
): Promise<void> {
	await runService("PORT", (port) => {
		const db = createDb(connectTo(env("CONNECTOR_URL")));
		return serve(port, name, mutations, db);
	});
}
