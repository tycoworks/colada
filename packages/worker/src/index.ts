// The worker, which serves an app's mutations on Restate. App code never imports it.
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import type { Db, Mutation } from "@tycoworks/colada";
import {
	connectTo,
	env,
	envInteger,
	log,
	runService,
	serveHttp,
} from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import { format } from "node:util";
import { createDb } from "./db.ts";
import { countRuns } from "./metrics.ts";

// Serves the app's mutations as one Restate service, named after the app, so a client calls each at
// /<app>/<mutation>. Restate calls the worker on PORT, and Kubernetes asks whether it's alive on HEALTH_PORT.
export async function start(
	name: string,
	mutations: Record<string, Mutation>,
): Promise<void> {
	await runService("PORT", async (port) => {
		const stopHealth = await serveHealth(envInteger("HEALTH_PORT"));
		const db = createDb(connectTo(env("CONNECTOR_URL")));
		const service = toService(name, mutations, db);
		const stopRestate = await serveRestate(port, service);
		return () => {
			stopRestate();
			stopHealth();
		};
	});
}

// The mutations as Restate runs them, with each run traced and counted
function toService(name: string, mutations: Record<string, Mutation>, db: Db) {
	const handlers = Object.fromEntries(
		Object.entries(mutations).map(([key, mutation]) => [
			key,
			(ctx: restate.Context) =>
				Promise.resolve(mutation.handler({ db, log: ctx.console })),
		]),
	);
	const tracer = trace.getTracer("worker");
	const hooks = [openTelemetryHook({ tracer }), countRuns()];
	return restate.service({ name, handlers, options: { hooks } });
}

// Serves the mutations to Restate on a port, and returns the function that stops it. Stopping lets the ones that are
// running finish.
async function serveRestate(
	port: number,
	service: restate.ServiceDefinition<string, unknown>,
): Promise<() => void> {
	const server = createServer(
		restate.createEndpointHandler({ services: [service], logger }),
	);
	server.listen(port);
	await once(server, "listening");
	return () => {
		server.close();
	};
}

// Answers every request, for as long as the worker isn't stuck. It has a port of its own because Kubernetes asks over
// HTTP/1, and Restate's SDK only answers HTTP/2.
async function serveHealth(port: number): Promise<() => void> {
	return serveHttp(port, (_request, response) => {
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
