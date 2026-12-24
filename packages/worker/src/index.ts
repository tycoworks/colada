// The worker, which serves an app's mutations on Restate. App code never imports it.
import assert from "node:assert/strict";
import * as restate from "@restatedev/restate-sdk";
import type { App } from "@tycoworks/colada";
import { env } from "./env.ts";

// Serves the app's mutations as one Restate service, named after the app, so a client calls each at
// /<app>/<mutation>. Restate calls the worker on PORT.
export async function start(name: string, app: App): Promise<void> {
	const port = Number(env("PORT"));
	assert(Number.isInteger(port), "PORT must be a whole number");
	const handlers = Object.fromEntries(
		Object.entries(app.mutations).map(([key, mutation]) => [
			key,
			() => Promise.resolve(mutation.handler()),
		]),
	);
	await restate.serve({
		services: [restate.service({ name, handlers })],
		port,
	});
}
