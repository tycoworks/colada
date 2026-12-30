// Runs each trigger when its view changes. Each batch of changes is a job in the trigger's own queue, so they run one at
// a time, in order.
import { log, type Connector } from "@tycoworks/colada-common";
import type { Changes, Db, Row, Trigger, View } from "@tycoworks/colada-sdk";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import type { Engine, Job, JobContext } from "../core/engine.ts";
import { subscribe } from "../core/subscribe.ts";
import type { SubscriptionMetrics } from "../metrics.ts";

const JobName = { LastTime: "lastTime", RunBatch: "runBatch" } as const;

// What a job is given, and what it saved, have no types of their own
const TIME = z.bigint().optional();
const BATCH = z.object({
	timestamp: z.bigint(),
	restarted: z.boolean(),
	changes: z.custom<Changes<Row<View>>>(),
});

// The time of a trigger's last finished batch is saved under this name
const LAST_TIME = "lastTime";

// How long to wait before subscribing again, which is what gRPC first waits before it reconnects
const RETRY_MS = 1000;

// Subscribes to every trigger's view, and puts each batch of changes in its queue. Returns the function that stops them.
export function startTriggers(
	triggers: Record<string, Trigger>,
	connector: Connector,
	engine: Engine,
	heartbeatMs: number,
	metrics: SubscriptionMetrics,
): () => void {
	const stopping = new AbortController();
	const { signal } = stopping;
	for (const [name, { view, where }] of Object.entries(triggers)) {
		void keepSubscribed(name, signal, metrics, async () => {
			const lastTime = await engine.run(
				name,
				JobName.LastTime,
				undefined,
				signal,
			);
			const since = TIME.parse(lastTime);
			const batches = metrics.trackDelay(
				name,
				subscribe(connector, view, where, since, heartbeatMs, signal),
			);
			for await (const batch of batches) {
				await engine.run(name, JobName.RunBatch, batch, signal);
			}
		});
	}
	return () => {
		stopping.abort();
	};
}

// The jobs in a trigger's queue, which is named after it
export function toJobs(
	triggers: Record<string, Trigger>,
	db: Db,
): Record<string, Job> {
	async function runBatch(ctx: JobContext, input: unknown): Promise<void> {
		// A deploy can remove a trigger while the old worker still has changes for it
		if (!Object.hasOwn(triggers, ctx.queue)) {
			return;
		}
		const { timestamp, restarted, changes } = BATCH.parse(input);
		const lastTime = TIME.parse(await ctx.get(LAST_TIME));
		// A worker that stops before it hears that a batch is finished sends it again
		if (lastTime !== undefined && timestamp <= lastTime) {
			return;
		}
		const trigger = triggers[ctx.queue];
		// A new trigger has nothing to miss
		if (restarted && lastTime !== undefined) {
			const rows = await db.select().from(trigger.view).where(trigger.where);
			await trigger.onResync({ db }, rows);
		} else if (!isEmpty(changes)) {
			await trigger.handler({ db }, changes);
		}
		ctx.set(LAST_TIME, timestamp);
	}

	return {
		[JobName.LastTime]: (ctx) => ctx.get(LAST_TIME),
		[JobName.RunBatch]: runBatch,
	};
}

function isEmpty({ inserts, updates, deletes }: Changes<unknown>): boolean {
	return inserts.length + updates.length + deletes.length === 0;
}

// Subscribes again after a failure. Returns once the view can't change any more, or the signal aborts.
async function keepSubscribed(
	trigger: string,
	signal: AbortSignal,
	metrics: SubscriptionMetrics,
	runBatches: () => Promise<void>,
): Promise<void> {
	while (true) {
		try {
			await runBatches();
			return;
		} catch (error) {
			if (signal.aborted) {
				return;
			}
			log.warn(
				{ err: error, trigger },
				"A trigger was interrupted, so subscribing again",
			);
			metrics.countFailure(trigger);
		}
		// The wait doesn't keep a worker that's stopping alive
		await setTimeout(RETRY_MS, undefined, { ref: false });
	}
}
