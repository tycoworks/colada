// Serves the app's code on Restate, which calls it. Nothing else in the worker knows about Restate.
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import type {
	App,
	Changes,
	Db,
	Engine,
	Mutation,
	Trigger,
	View,
} from "@tycoworks/colada";
import { log } from "@tycoworks/colada-common";
import { once } from "node:events";
import { createServer } from "node:http2";
import { format } from "node:util";
import { deserialize, serialize } from "node:v8";
import {
	createMutationCounter,
	createTriggerCounter,
	type CountRun,
} from "./metrics.ts";

// The format that Restate saves a trigger's changes in, since JSON can't hold a date or a large number
const CHANGES_FORMAT: restate.Serde<Changes<View["$inferSelect"]>> = {
	contentType: "application/octet-stream",
	serialize,
	deserialize,
};

// Serves the app to Restate, and returns the function that stops it. Stopping lets the runs that have started finish.
export async function serve(
	{ port, retentionDays }: Engine,
	name: string,
	app: App,
	db: Db,
): Promise<() => void> {
	const services = [
		defineMutations(name, app.api.mutations ?? {}, db, retentionDays),
		defineTriggers(name, app.triggers ?? {}, db, retentionDays),
	];
	const server = createServer(
		restate.createEndpointHandler({ services, logger }),
	);
	server.listen(port);
	await once(server, "listening");
	return () => {
		server.close();
	};
}

// The mutations are one Restate service, which runs its calls side by side. It's named after the app, so a client calls
// each at /<app>/<mutation>.
function defineMutations(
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
	const countRun = createMutationCounter(isFailure);
	const options = toOptions(countRun, retentionDays);
	return restate.service({ name, handlers, options });
}

// The triggers are one Restate object, which runs the calls for each key one at a time, in order. Each trigger has a
// key of its own.
function defineTriggers(
	name: string,
	triggers: Record<string, Trigger>,
	db: Db,
	retentionDays: number,
) {
	const handlers = Object.fromEntries(
		Object.entries(triggers).map(([key, trigger]) => [
			key,
			restate.handlers.object.exclusive(
				{ input: CHANGES_FORMAT },
				async (_, changes) => {
					await trigger.handler({ db }, changes);
				},
			),
		]),
	);
	const countRun = createTriggerCounter(isFailure);
	const options = toOptions(countRun, retentionDays);
	return restate.object({ name: `${name}-triggers`, handlers, options });
}

// Each run is traced and counted, and Restate remembers it for the days given
function toOptions(countRun: CountRun, retentionDays: number) {
	const tracer = trace.getTracer("worker");
	const retention = { days: retentionDays };
	return {
		hooks: [openTelemetryHook({ tracer }), countRuns(countRun)],
		journalRetention: retention,
		// Restate keeps no journal for longer than this when a call has an idempotency key
		idempotencyRetention: retention,
	};
}

// Gives the hook that Restate's SDK wraps around each run
function countRuns(countRun: CountRun): restate.HooksProvider {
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
