// The worker's only link to Restate. Restate calls the worker to run the app's code, and the worker asks it to run
// triggers.
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import {
	connect,
	Opts,
	type RetryFailure,
	type RetryPolicy,
} from "@restatedev/restate-sdk-clients";
import { openTelemetryHook } from "@restatedev/restate-sdk-opentelemetry";
import type {
	Db,
	Engine,
	Mutation,
	RowOf,
	Trigger,
	View,
} from "@tycoworks/colada";
import { log, type Batch } from "@tycoworks/colada-common";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http2";
import { setTimeout } from "node:timers/promises";
import { format } from "node:util";
import { createMutationCounter, createTriggerCounter } from "../metrics.ts";
import { defineMutations } from "./mutations.ts";
import {
	defineTriggers,
	describeTriggers,
	type CurrentBatches,
} from "./triggers.ts";

// How long to wait before asking again for a batch that wasn't run
const RETRY_MS = 1000;

export interface EngineConnection {
	// Resolves once the trigger has finished the batch
	runTrigger(
		trigger: string,
		batch: Batch<RowOf<View>>,
		signal: AbortSignal,
	): Promise<void>;
	// Lets the runs that have started finish
	stop(): void;
}

export async function connectToEngine(
	{ url, port, retentionDays }: Engine,
	name: string,
	mutations: Record<string, Mutation>,
	triggers: Record<string, Trigger>,
	db: Db,
): Promise<EngineConnection> {
	const currentBatches: CurrentBatches = new Map();
	const services = [
		defineMutations(name, mutations, db, createMutationCounter(isFailure)),
		defineTriggers(
			name,
			triggers,
			db,
			createTriggerCounter(isFailure),
			currentBatches,
		),
	];
	const server = await startServer(port, services, retentionDays);
	return {
		async runTrigger(trigger, batch, signal) {
			const askRestate = () =>
				requestRun(url, name, trigger, batch.timestamp, signal);
			currentBatches.set(trigger, batch);
			// Restate may have called another worker, which isn't on this batch
			while (!(await askRestate())) {
				await setTimeout(RETRY_MS, undefined, { signal });
			}
			currentBatches.delete(trigger);
		},
		stop() {
			server.close();
		},
	};
}

// Restate calls the worker over HTTP
async function startServer(
	port: number,
	services: restate.EndpointOptions["services"],
	retentionDays: number,
) {
	const defaultServiceOptions = toServiceOptions(retentionDays);
	const server = createServer(
		restate.createEndpointHandler({ services, defaultServiceOptions, logger }),
	);
	server.listen(port);
	await once(server, "listening");
	return server;
}

// Asks Restate to run a trigger on the batch from a time, and returns whether it's finished
async function requestRun(
	url: string,
	app: string,
	trigger: string,
	time: bigint,
	signal: AbortSignal,
): Promise<boolean> {
	const ingress = connect({ url, retry: retryForever(trigger) });
	const client = ingress.client(describeTriggers(app), trigger);
	// Restate's client only tries a call again if it has a key
	const options = Opts.from<string, boolean>({
		idempotencyKey: randomUUID(),
		signal,
	});
	return client.runBatch(String(time), options);
}

// There's no limit, since giving up would lose the changes. Restate refuses a call until it knows the worker, so a new
// worker's first tries can fail.
function retryForever(trigger: string): RetryPolicy {
	return {
		maxAttempts: false,
		maxDuration: false,
		shouldRetry: (failure) => {
			log.warn({ ...reasonOf(failure), trigger }, "Restate didn't answer");
			return true;
		},
	};
}

function reasonOf(failure: RetryFailure) {
	return failure.kind === "network"
		? { err: failure.error }
		: { status: failure.status, body: failure.body };
}

// Each run is traced, and Restate remembers it for the days given
function toServiceOptions(retentionDays: number) {
	const tracer = trace.getTracer("worker");
	const retention = { days: retentionDays };
	return {
		hooks: [openTelemetryHook({ tracer })],
		journalRetention: retention,
		// Restate keeps no journal for longer than this when a call has an idempotency key
		idempotencyRetention: retention,
	};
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
