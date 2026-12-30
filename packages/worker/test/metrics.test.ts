// Reads how far behind a trigger is as Prometheus would, with a stand-in for the meter that reports it
import {
	createNoopMeter,
	metrics,
	type ObservableCallback,
	type ObservableGauge,
} from "@opentelemetry/api";
import type { Batch } from "@tycoworks/colada-common";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createSubscriptionMetrics } from "../src/metrics.ts";

const TRIGGER = "recordTrades";
const NOW = Date.parse("2026-12-30T14:30:00Z");

await test("a trigger is behind from when the worker starts", (t) => {
	const { delay } = setUp(t);
	t.mock.timers.tick(1000);
	assert.equal(delay(), 1000);
});

await test("a trigger is as far behind as its batch is old, until it's finished", async (t) => {
	const { runBatches, delay } = setUp(t);
	const batches = send(NOW - 1000, () => {
		assert.equal(delay(), 0);
	});
	await runBatches(batches, () => {
		assert.equal(delay(), 1000);
		t.mock.timers.tick(500);
		assert.equal(delay(), 1500);
	});
});

await test("a trigger that was up to date is behind again while it's stuck on its next batch", async (t) => {
	const { runBatches, delay } = setUp(t);
	async function* sendTwo() {
		yield* send(NOW - 1000);
		yield* send(NOW);
	}
	await runBatches(sendTwo(), ({ timestamp }) => {
		if (timestamp === BigInt(NOW)) {
			t.mock.timers.tick(500);
			assert.equal(delay(), 500);
		}
	});
});

await test("a trigger whose job failed is still as far behind as its batch is old", async (t) => {
	const { runBatches, delay } = setUp(t);
	const running = runBatches(send(NOW - 1000), () => {
		throw new Error("Restate went away");
	});
	await assert.rejects(running, { message: "Restate went away" });
	t.mock.timers.tick(500);
	assert.equal(delay(), 1500);
});

await test("a trigger whose subscription fails is as far behind as its last batch is old", async (t) => {
	const { runBatches, delay } = setUp(t);
	const batches = send(NOW - 1000, () => {
		t.mock.timers.tick(5000);
		throw new Error("The connector went away");
	});
	const running = runBatches(batches, () => undefined);
	await assert.rejects(running, { message: "The connector went away" });
	t.mock.timers.tick(500);
	assert.equal(delay(), 6500);
});

await test("a trigger that keeps failing after its first batch gets further and further behind", async (t) => {
	const { runBatches, delay } = setUp(t);
	for (const behind of [1500, 2000, 2500]) {
		// It carries on from the same time whenever it subscribes again
		const batches = send(NOW - 1000, () => {
			throw new Error("A value can't be read");
		});
		const running = runBatches(batches, () => undefined);
		await assert.rejects(running, { message: "A value can't be read" });
		t.mock.timers.tick(500);
		assert.equal(delay(), behind);
	}
});

await test("a trigger whose subscription ends without an error is up to date", async (t) => {
	const { runBatches, delay } = setUp(t);
	await runBatches(send(NOW - 1000), () => undefined);
	t.mock.timers.tick(500);
	assert.equal(delay(), 0);
});

await test("a trigger is never less than 0 behind, even if the database's clock is ahead", async (t) => {
	const { runBatches, delay } = setUp(t);
	await runBatches(send(NOW + 1000), () => {
		assert.equal(delay(), 0);
	});
});

// The worker's metrics for one trigger, with a clock that only a test moves
function setUp(t: TestContext) {
	t.mock.timers.enable({ apis: ["Date"], now: NOW });
	const callbacks: ObservableCallback[] = [];
	const gauge: ObservableGauge = {
		addCallback: (callback) => {
			callbacks.push(callback);
		},
		removeCallback: () => undefined,
	};
	const meter = Object.assign(createNoopMeter(), {
		createObservableGauge: () => gauge,
	});
	t.mock.method(metrics, "getMeter", () => meter);
	const subscriptionMetrics = createSubscriptionMetrics([TRIGGER]);
	return {
		// Does a job for each batch, as the worker does
		runBatches: async (
			subscription: AsyncIterable<Batch<never>>,
			job: (batch: Batch<never>) => void,
		) => {
			const batches = subscriptionMetrics.trackDelay(TRIGGER, subscription);
			for await (const batch of batches) {
				job(batch);
			}
		},
		// How far behind the trigger is now
		delay: () => {
			const delays = new Map<unknown, number>();
			for (const callback of callbacks) {
				void callback({
					observe: (value, labels) => {
						delays.set(labels?.trigger, value);
					},
				});
			}
			return delays.get(TRIGGER);
		},
	};
}

// Sends an empty batch, and then does something once the trigger has finished it and waits for the next
async function* send(
	time: number,
	whileWaiting?: () => void,
): AsyncGenerator<Batch<never>> {
	const changes = { inserts: [], updates: [], deletes: [] };
	yield await Promise.resolve({
		timestamp: BigInt(time),
		restarted: false,
		changes,
	});
	whileWaiting?.();
}
