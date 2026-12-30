// A stand-in for the connector, whose queries give the same rows, and whose subscriptions send what a test gives them
import type {
	Batch,
	Connector,
	RowValues,
	Statement,
} from "@tycoworks/colada-common";
import assert from "node:assert/strict";
import { ReadableStream, TransformStream } from "node:stream/web";

interface TestConnector extends Connector {
	// Waits for the worker's next subscription
	subscribed(): Promise<Subscription>;
}

interface Subscription {
	// The SELECT it follows
	statement: Statement;
	// The columns it said are the view's key
	key: string[];
	// The time the worker asked to start from
	from: bigint | undefined;
	// How long it said the view can be quiet before a heartbeat
	heartbeatMs: number | undefined;
	// Sends a batch, and waits until the worker has finished with it. Throws if the subscription has already ended.
	send(batch: Batch<RowValues>): Promise<void>;
	// Ends it with an error
	fail(error: Error): void;
}

// A batch on its way to the worker
interface Sent {
	batch: Batch<RowValues>;
	finish(): void;
}

export function createConnector(rows: RowValues[]): TestConnector {
	// Holds each subscription until the test takes it
	const opened = new TransformStream<Subscription, Subscription>();
	const writer = opened.writable.getWriter();
	const reader = opened.readable.getReader();
	return {
		isReady: () => Promise.resolve(true),
		query: () => Promise.resolve(rows),
		async *subscribe({ statement, key, from, heartbeatMs }, signal) {
			const batches = new ReadableStream<Sent>({
				start(controller) {
					signal?.addEventListener("abort", () => {
						controller.error(signal.reason);
					});
					void writer.write({
						statement,
						key,
						from,
						heartbeatMs,
						send: (batch) =>
							new Promise((finish) => {
								controller.enqueue({ batch, finish });
							}),
						fail: (error) => {
							controller.error(error);
						},
					});
				},
			});
			try {
				for await (const sent of batches) {
					yield sent.batch;
					// The worker has asked for the next one
					sent.finish();
				}
			} catch (error) {
				// The real one ends without an error too, when the worker stops it
				if (signal?.aborted !== true) {
					throw error;
				}
			}
		},
		async subscribed() {
			const { value } = await reader.read();
			assert(value);
			return value;
		},
	};
}
