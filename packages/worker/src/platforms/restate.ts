// Runs functions and queues on Restate, which calls the worker each time there's something to run
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import {
	connect,
	defaultShouldRetry,
	Opts,
	type RetryFailure,
	type RetryPolicy,
} from "@restatedev/restate-sdk-clients";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import { log } from "@tycoworks/colada-common";
import type { Engine as EngineSettings } from "@tycoworks/colada-sdk";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http2";
import { format } from "node:util";
import { deserialize, serialize } from "node:v8";
import { toSchema } from "../core/args.ts";
import type { Engine, Job, RunnableFn } from "../core/engine.ts";

// How what goes in and out of a job is written down, which keeps the dates and bigints that JSON can't
const SERDE: restate.Serde<unknown> = {
	contentType: "application/octet-stream",
	serialize: (value) => serialize(value),
	deserialize: (bytes): unknown => deserialize(bytes),
};

export async function connectToRestate(
	{ url, port, retentionDays, handlerTimeoutMs }: EngineSettings,
	app: string,
	functions: Record<string, RunnableFn>,
	jobs: Record<string, Job>,
): Promise<Engine> {
	const queues = `${app}-queues`;
	const services = [
		// Runs its calls side by side. A client calls each function at /<app>/<function>.
		restate.service({ name: app, handlers: toFnHandlers(functions) }),
		// Runs one call at a time for each key, so each queue is a key. A finished job is forgotten straight away, since its
		// input can be large.
		restate.object({
			name: queues,
			handlers: toHandlers(jobs),
			options: { journalRetention: 0, idempotencyRetention: 0, serde: SERDE },
		}),
	];
	const server = await startServer(
		port,
		services,
		retentionDays,
		handlerTimeoutMs,
	);
	const client = connect({ url, serde: SERDE, retry: retryForever });
	return {
		run(queue, job, input, signal) {
			return client.call<unknown, unknown>({
				service: queues,
				key: queue,
				handler: job,
				parameter: input,
				// Restate's client only asks again if there's a key, and it then gets the same run
				opts: Opts.from({ signal, idempotencyKey: randomUUID() }),
			});
		},
		stop() {
			server.close();
		},
	};
}

// Asks for a job's result again after any failure that can pass, such as Restate restarting, or Node giving up on a slow
// job. There's no limit, since a job can take any time. One that has just finished runs again, which every job has to
// allow for anyway.
const retryForever: RetryPolicy = {
	maxAttempts: false,
	maxDuration: false,
	shouldRetry: (failure) => {
		const canPass = defaultShouldRetry(failure);
		if (canPass) {
			log.warn(reasonOf(failure), "A call to Restate failed, so trying again");
		}
		return canPass;
	},
};

function reasonOf(failure: RetryFailure) {
	return failure.kind === "network"
		? { err: failure.error }
		: { status: failure.status, body: failure.body };
}

// Each function as Restate calls it. A call whose arguments don't fit gets a 400, and isn't tried again.
function toFnHandlers(functions: Record<string, RunnableFn>) {
	return Object.fromEntries(
		Object.entries(functions).map(([name, fn]) => [
			name,
			restate.handlers.handler(
				{
					input: restate.serde.schema(toSchema(fn.args)),
					// Without this, a function that can be called with an empty body can't be sent any arguments
					accept: restate.serde.json.contentType,
					ingressPrivate: fn.private,
				},
				(_ctx: restate.Context, args) => fn.run(args),
			),
		]),
	);
}

// Each job as Restate calls it, with what the job can use made from Restate's own context
function toHandlers(jobs: Record<string, Job>) {
	return Object.fromEntries(
		Object.entries(jobs).map(([name, job]) => [
			name,
			(ctx: restate.ObjectContext, input: unknown) =>
				job(
					{
						queue: ctx.key,
						// Restate gives null when there's nothing saved
						get: async (key) => (await ctx.get<unknown>(key)) ?? undefined,
						set: (key, value) => {
							ctx.set(key, value);
						},
					},
					input,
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
