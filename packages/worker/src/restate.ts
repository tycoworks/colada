// Serves the app's code on Restate, which calls it. Nothing else in the worker knows about Restate.
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import type { Db, Engine, Mutation } from "@tycoworks/colada";
import { log } from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import { format } from "node:util";
import { createRunCounter } from "./metrics.ts";

// Serves the mutations to Restate, and returns the function that stops it. Stopping lets the ones that are
// running finish.
export async function serve(
	{ port, retentionDays }: Engine,
	name: string,
	mutations: Record<string, Mutation>,
	db: Db,
): Promise<() => void> {
	const service = toService(name, mutations, db, retentionDays);
	const server = createServer(
		restate.createEndpointHandler({ services: [service], logger }),
	);
	server.listen(port);
	await once(server, "listening");
	return () => {
		server.close();
	};
}

// The mutations as one Restate service, named after the app, so a client calls each at /<app>/<mutation>. Each run is
// traced and counted.
function toService(
	name: string,
	mutations: Record<string, Mutation>,
	db: Db,
	retentionDays: number,
) {
	const handlers = Object.fromEntries(
		Object.entries(mutations).map(([key, mutation]) => [
			key,
			() => Promise.resolve(mutation.handler({ db })),
		]),
	);
	const tracer = trace.getTracer("worker");
	const hooks = [openTelemetryHook({ tracer }), countRuns()];
	const retention = { days: retentionDays };
	return restate.service({
		name,
		handlers,
		options: {
			hooks,
			journalRetention: retention,
			// Restate keeps no journal for longer than this when a call has an idempotency key
			idempotencyRetention: retention,
		},
	});
}

// Gives the hook that Restate's SDK wraps around each run
function countRuns(): restate.HooksProvider {
	const countRun = createRunCounter(isFailure);
	return ({ request }) => ({
		interceptor: {
			handler: (run) => countRun(request.target.handler, run),
		},
	});
}

// Restate also ends a run with an error when it pauses one, or loses its connection
function isFailure(error: unknown): boolean {
	return !restate.internal.isSuspendedError(error);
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
