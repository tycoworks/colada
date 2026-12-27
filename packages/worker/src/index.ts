// The worker, which serves an app's mutations on Restate. App code never imports it.
import { format } from "node:util";
import * as restate from "@restatedev/restate-sdk";
import type { Mutation } from "@tycoworks/colada";
import { envInteger, log } from "@tycoworks/colada-common";

// Serves the app's mutations as one Restate service, named after the app, so a client calls each at
// /<app>/<mutation>. Restate calls the worker on PORT.
export async function start(
	name: string,
	mutations: Record<string, Mutation>,
): Promise<void> {
	const port = envInteger("PORT");
	const handlers = Object.fromEntries(
		Object.entries(mutations).map(([key, mutation]) => [
			key,
			() => Promise.resolve(mutation.handler()),
		]),
	);
	await restate.serve({
		services: [restate.service({ name, handlers })],
		port,
		logger,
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
