// Runs functions on Restate, which calls the worker each time there's something to run
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import { log } from "@tycoworks/colada-common";
import type { Engine } from "@tycoworks/colada-sdk";
import { once } from "node:events";
import { createServer } from "node:http2";
import { format } from "node:util";
import { toSchema } from "../core/args.ts";
import type { Job } from "../core/engine.ts";

// Runs the app's jobs, and returns the function that stops it. Stopping lets the jobs that are already running finish.
export async function serveOnRestate(
	{ port, retentionDays, handlerTimeoutMs }: Engine,
	app: string,
	jobs: Record<string, Job>,
): Promise<() => void> {
	const services = [
		// Runs its calls side by side. A client calls each function at /<app>/<function>.
		restate.service({ name: app, handlers: toHandlers(jobs) }),
	];
	const server = await startServer(
		port,
		services,
		retentionDays,
		handlerTimeoutMs,
	);
	return () => {
		server.close();
	};
}

// Each job as Restate calls it. A call whose arguments don't fit gets a 400, and isn't tried again.
function toHandlers(jobs: Record<string, Job>) {
	return Object.fromEntries(
		Object.entries(jobs).map(([name, job]) => [
			name,
			restate.handlers.handler(
				{
					input: restate.serde.schema(toSchema(job.args)),
					// Without this, a function that can be called with an empty body can't be sent any arguments
					accept: restate.serde.json.contentType,
					ingressPrivate: job.private,
				},
				(_ctx: restate.Context, args) => job.run(args),
			),
		]),
	);
}

// Restate calls the worker over HTTP
async function startServer(
	port: number,
	services: restate.EndpointOptions["services"],
	retentionDays: number,
	handlerTimeoutMs: number,
) {
	const defaultServiceOptions = toServiceOptions(
		retentionDays,
		handlerTimeoutMs,
	);
	const server = createServer(
		restate.createEndpointHandler({ services, defaultServiceOptions, logger }),
	);
	server.listen(port);
	await once(server, "listening");
	return server;
}

// Each run is traced, and Restate remembers it for the days given
function toServiceOptions(retentionDays: number, handlerTimeoutMs: number) {
	const tracer = trace.getTracer("worker");
	const retention = { days: retentionDays };
	return {
		hooks: [openTelemetryHook({ tracer })],
		journalRetention: retention,
		// Restate keeps no journal for longer than this when a call has an idempotency key
		idempotencyRetention: retention,
		// Restate only starts to count this once it has heard nothing from a run for a while, so a run gets a little longer
		abortTimeout: handlerTimeoutMs,
	};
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
