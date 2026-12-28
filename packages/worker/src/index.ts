// The worker, which serves an app's mutations on Restate. App code never imports it.
import { format } from "node:util";
import * as restate from "@restatedev/restate-sdk";
import type { Mutation } from "@tycoworks/colada";
import {
	connectTo,
	env,
	envInteger,
	log,
	serveHttp,
} from "@tycoworks/colada-common";
import { createDb } from "./db.ts";

// Serves the app's mutations as one Restate service, named after the app, so a client calls each at
// /<app>/<mutation>. Restate calls the worker on PORT, and Kubernetes asks whether it's alive on HEALTH_PORT.
export async function start(
	name: string,
	mutations: Record<string, Mutation>,
): Promise<void> {
	const port = envInteger("PORT");
	await serveHealth(envInteger("HEALTH_PORT"));
	const db = createDb(connectTo(env("CONNECTOR_URL")));
	const handlers = Object.fromEntries(
		Object.entries(mutations).map(([key, mutation]) => [
			key,
			(ctx: restate.Context) =>
				Promise.resolve(mutation.handler({ db, log: ctx.console })),
		]),
	);
	await restate.serve({
		services: [restate.service({ name, handlers })],
		port,
		logger,
	});
}

// Answers every request, for as long as the worker isn't stuck. It has a port of its own because Kubernetes asks over
// HTTP/1, and Restate's SDK only answers HTTP/2.
async function serveHealth(port: number): Promise<void> {
	await serveHttp(port, (_request, response) => {
		response.end();
	});
}

// Sends what Restate's SDK logs to the worker's own log
const logger: restate.LoggerTransport = (
	{ level, replaying, context },
	message: unknown,
	...details: unknown[]
) => {
	// Restate runs a handler again to recover it, and its entries were logged the first time
	if (!replaying) {
		log[level](
			{ invocationId: context?.invocationId },
			format(message, ...details),
		);
	}
};
