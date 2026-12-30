// The worker's only link to Restate. Restate calls the worker to run the app's code, and the worker asks it to run
// triggers.
import { trace } from "@opentelemetry/api";
import * as restate from "@restatedev/restate-sdk";
import { connect, Opts } from "@restatedev/restate-sdk-clients";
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
	// The time of the last batch that a trigger finished, if there is one
	lastTime(trigger: string, signal: AbortSignal): Promise<bigint | undefined>;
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
		defineMutations(name, mutations, db, createMutationCounter()),
		defineTriggers(name, triggers, db, createTriggerCounter(), currentBatches),
	];
	const server = await startServer(port, services, retentionDays);
	const clientFor = (trigger: string) =>
		connect({ url }).client(describeTriggers(name), trigger);
	return {
		async lastTime(trigger, signal) {
			const time = await clientFor(trigger).lastTime(Opts.from({ signal }));
			return time === null ? undefined : BigInt(time);
		},
		async runTrigger(trigger, batch, signal) {
			const client = clientFor(trigger);
			const time = String(batch.timestamp);
			currentBatches.set(trigger, batch);
			// Restate may have called another worker, which isn't on this batch
			while (!(await client.runBatch(time, Opts.from({ signal })))) {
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
