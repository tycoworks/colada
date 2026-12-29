// Sends on each batch of changes to the views that the app's triggers are on
import type { Trigger } from "@tycoworks/colada";
import { log, type Connector } from "@tycoworks/colada-common";
import { setTimeout } from "node:timers/promises";
import { subscribe } from "./db.ts";
import { createSubscriptionFailureCounter } from "./metrics.ts";
import type { Send } from "./restate.ts";

// How long to wait before subscribing again, which is what gRPC first waits before it reconnects
const RETRY_MS = 1000;

// Subscribes to every trigger's view, until the function it returns is called
export function startTriggers(
	triggers: Record<string, Trigger>,
	connector: Connector,
	send: Send,
): () => void {
	const stopping = new AbortController();
	const { signal } = stopping;
	for (const [name, { view }] of Object.entries(triggers)) {
		void keepSubscribed(name, signal, async () => {
			// Each batch is saved before the next one is read, so they're saved in order
			for await (const batch of subscribe(connector, view, signal)) {
				await send(name, batch, signal);
			}
		});
	}
	return () => {
		stopping.abort();
	};
}

// Subscribes again after a failure, and misses the changes in between. Returns once the view can't change any more, or
// the signal aborts.
async function keepSubscribed(
	trigger: string,
	signal: AbortSignal,
	sendChanges: () => Promise<void>,
): Promise<void> {
	const countFailure = createSubscriptionFailureCounter();
	while (true) {
		try {
			await sendChanges();
			return;
		} catch (error) {
			if (signal.aborted) {
				return;
			}
			log.warn({ err: error, trigger }, "A trigger's subscription failed");
			countFailure(trigger);
		}
		// The wait doesn't keep a worker that's stopping alive
		await setTimeout(RETRY_MS, undefined, { ref: false });
	}
}
