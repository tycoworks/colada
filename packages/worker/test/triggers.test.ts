// Runs triggers as the worker does, with stand-ins for Restate and the connector
import type { Batch, RowValues } from "@tycoworks/colada-common";
import {
	trigger,
	type Changes,
	type Row,
	type Trigger,
} from "@tycoworks/colada-sdk";
import { gte } from "drizzle-orm";
import {
	bigint,
	integer,
	pgSchema,
	pgView,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { startTriggers, toJobs } from "../src/app/triggers.ts";
import { createDb } from "../src/core/query.ts";
import { countTriggers, createSubscriptionMetrics } from "../src/metrics.ts";
import { createConnector } from "./connector.ts";
import { createEngine } from "./engine.ts";

const TIMEOUT = { timeout: 5000 };
const HEARTBEAT_MS = 1000;

const trades = pgView("trades", {
	id: integer().primaryKey(),
	symbol: text().notNull(),
	quantity: bigint({ mode: "bigint" }),
	booked_at: timestamp({ withTimezone: true }),
}).existing();

type TradeChanges = Changes<Row<typeof trades>>;

// Trades as the connector sends them, with their values in the order of the view's columns
const APPLE = [1, "AAPL", "100", "2026-12-30T14:30:00+00:00"];
const MICROSOFT = [2, "MSFT", "50", "2026-12-30T14:31:00+00:00"];
const NVIDIA = [3, "NVDA", "200", "2026-12-30T14:32:00+00:00"];

// For a trigger that never misses anything
const onResync = () => assert.fail("Nothing was missed");

await test(
	"batches run one at a time, in order, even when the app's code is slow",
	TIMEOUT,
	async () => {
		const steps: string[] = [];
		const recordTrades = trigger({
			view: trades,
			onResync,
			handler: async (_ctx, changes) => {
				const symbols = symbolsOf(changes);
				steps.push(`${symbols} started`);
				// Anything else that can run goes first
				await setImmediate();
				steps.push(`${symbols} finished`);
			},
		});
		const { connector, startWorker } = setUp({ recordTrades });
		startWorker();
		const subscription = await connector.subscribed();
		await Promise.all([
			subscription.send(booked(2n, APPLE)),
			subscription.send(booked(3n, MICROSOFT)),
			subscription.send(booked(4n, NVIDIA)),
		]);
		assert.deepEqual(steps, [
			"AAPL started",
			"AAPL finished",
			"MSFT started",
			"MSFT finished",
			"NVDA started",
			"NVDA finished",
		]);
	},
);

await test(
	"a restarted worker subscribes from the time of the last finished batch",
	TIMEOUT,
	async () => {
		const { connector, startWorker } = setUp({ recordTrades: recordIn([]) });
		const stop = startWorker();
		const before = await connector.subscribed();
		await before.send(booked(2n, APPLE));
		await before.send(booked(3n, MICROSOFT));
		stop();
		startWorker();
		const after = await connector.subscribed();
		assert.equal(after.from, 3n);
	},
);

await test(
	"a heartbeat moves the time that a restarted worker carries on from",
	TIMEOUT,
	async () => {
		const runs: string[] = [];
		const { connector, startWorker } = setUp({ recordTrades: recordIn(runs) });
		const stop = startWorker();
		const before = await connector.subscribed();
		await before.send(booked(2n, APPLE));
		await before.send(empty(3n));
		stop();
		startWorker();
		const after = await connector.subscribed();
		assert.equal(after.from, 3n);
		assert.deepEqual(runs, ["AAPL"]);
	},
);

await test(
	"a new trigger asks for only the changes from now on, with heartbeats",
	TIMEOUT,
	async () => {
		const { connector, startWorker } = setUp({ recordTrades: recordIn([]) });
		startWorker();
		const { snapshot, from, heartbeatMs } = await connector.subscribed();
		assert.deepEqual(
			{ snapshot, from, heartbeatMs },
			{ snapshot: false, from: undefined, heartbeatMs: HEARTBEAT_MS },
		);
	},
);

await test(
	"a handler that fails runs again on the same changes, before the next batch",
	TIMEOUT,
	async () => {
		const runs: string[] = [];
		const recordTrades = trigger({
			view: trades,
			onResync,
			handler: (_ctx, changes) => {
				runs.push(symbolsOf(changes));
				if (runs.length === 1) {
					throw new Error("The app's code failed");
				}
			},
		});
		const { connector, failures, startWorker } = setUp({ recordTrades });
		startWorker();
		const subscription = await connector.subscribed();
		await subscription.send(booked(2n, APPLE));
		await subscription.send(booked(3n, MICROSOFT));
		assert.deepEqual(runs, ["AAPL", "AAPL", "MSFT"]);
		// The subscription has nothing to do with it
		assert.deepEqual(failures, []);
	},
);

await test(
	"a trigger on a view with a key of two columns subscribes with both",
	TIMEOUT,
	async () => {
		const holdings = pgView("holdings", {
			account: text("account_id").primaryKey(),
			symbol: text().primaryKey(),
			quantity: integer(),
		}).existing();
		const { connector, startWorker } = setUp({
			recordHoldings: trigger({
				view: holdings,
				onResync,
				handler: () => undefined,
			}),
		});
		startWorker();
		const subscription = await connector.subscribed();
		assert.deepEqual(subscription.key, ["account_id", "symbol"]);
	},
);

await test(
	"a query and a trigger both read a view from its own schema",
	TIMEOUT,
	async (t) => {
		const positions = pgSchema("risk")
			.view("positions", {
				instrument_id: integer().primaryKey(),
				symbol: text(),
			})
			.existing();
		const { connector, startWorker } = setUp({
			recordPositions: trigger({
				view: positions,
				onResync,
				handler: () => undefined,
			}),
		});
		const queries = t.mock.method(connector, "query");
		await createDb(connector).select().from(positions);
		startWorker();
		const subscription = await connector.subscribed();
		const inSchema = / from "risk"\."positions"$/;
		assert.match(queries.mock.calls[0].arguments[0].sql, inSchema);
		assert.match(subscription.statement.sql, inSchema);
	},
);

await test(
	"a trigger with a where only follows the rows that match it, and gets only those after missing changes",
	TIMEOUT,
	async (t) => {
		const runs: string[] = [];
		const { connector, startWorker } = setUp({
			recordLarge: trigger({
				view: trades,
				where: gte(trades.quantity, 100n),
				onResync: (_ctx, rows) => {
					runs.push(...rows.map(({ symbol }) => symbol));
				},
				handler: () => undefined,
			}),
		});
		const queries = t.mock.method(connector, "query", () =>
			Promise.resolve([APPLE]),
		);
		startWorker();
		const subscription = await connector.subscribed();
		await subscription.send(empty(2n));
		await subscription.send({ ...empty(5n), restarted: true });
		const statement = {
			sql: 'select "id", "symbol", "quantity", "booked_at" from "trades" where "trades"."quantity" >= $1',
			params: [100n],
		};
		assert.deepEqual(subscription.statement, statement);
		assert.deepEqual(subscription.key, ["id"]);
		assert.deepEqual(queries.mock.calls[0].arguments, [statement]);
		assert.deepEqual(runs, ["AAPL"]);
	},
);

await test(
	"a batch that's already finished is skipped when it's sent again",
	TIMEOUT,
	async () => {
		const runs: string[] = [];
		const { connector, startWorker } = setUp({ recordTrades: recordIn(runs) });
		// During a deploy, the old worker and the new one both send every batch
		startWorker();
		startWorker();
		const before = await connector.subscribed();
		const after = await connector.subscribed();
		for (const subscription of [before, after]) {
			await subscription.send(booked(2n, APPLE));
			await subscription.send(booked(3n, MICROSOFT));
		}
		assert.deepEqual(runs, ["AAPL", "MSFT"]);
	},
);

await test(
	"the first batch, which has no changes, saves its time without running the app's code",
	TIMEOUT,
	async () => {
		const runs: string[] = [];
		const { connector, startWorker } = setUp({ recordTrades: recordIn(runs) });
		const stop = startWorker();
		const before = await connector.subscribed();
		await before.send(empty(1n));
		stop();
		startWorker();
		const after = await connector.subscribed();
		assert.equal(after.from, 1n);
		assert.deepEqual(runs, []);
	},
);

await test(
	"a trigger that missed changes gets the rows as they are now, then the changes after that",
	TIMEOUT,
	async () => {
		const runs: unknown[] = [];
		const recordTrades = trigger({
			view: trades,
			onResync: async (_ctx, rows) => {
				// Anything else that can run goes first
				await setImmediate();
				runs.push(rows);
			},
			handler: (_ctx, changes) => {
				runs.push(symbolsOf(changes));
			},
		});
		const { connector, startWorker } = setUp({ recordTrades });
		const stop = startWorker();
		const before = await connector.subscribed();
		await before.send(booked(2n, APPLE));
		stop();
		startWorker();
		const after = await connector.subscribed();
		await after.send({ ...empty(5n), restarted: true });
		await after.send(booked(6n, NVIDIA));
		assert.deepEqual(runs, [
			"AAPL",
			[
				trade(1, "AAPL", 100n, "2026-12-30T14:30:00Z"),
				trade(2, "MSFT", 50n, "2026-12-30T14:31:00Z"),
			],
			"NVDA",
		]);
	},
);

await test(
	"an onResync that fails runs again, and then its time is saved",
	TIMEOUT,
	async () => {
		const runs: number[] = [];
		const recordTrades = trigger({
			view: trades,
			onResync: (_ctx, rows) => {
				runs.push(rows.length);
				if (runs.length === 1) {
					throw new Error("The app's code failed");
				}
			},
			handler: () => undefined,
		});
		const { connector, startWorker } = setUp({ recordTrades });
		const stopFirst = startWorker();
		const first = await connector.subscribed();
		await first.send(booked(2n, APPLE));
		stopFirst();
		const stopSecond = startWorker();
		const second = await connector.subscribed();
		await second.send({ ...empty(5n), restarted: true });
		stopSecond();
		startWorker();
		const third = await connector.subscribed();
		assert.deepEqual(runs, [2, 2]);
		assert.equal(third.from, 5n);
	},
);

await test(
	"a subscription that fails is counted, and starts again from the last finished batch",
	TIMEOUT,
	async (t) => {
		const { connector, failures, startWorker } = setUp({
			recordTrades: recordIn([]),
		});
		startWorker();
		const before = await connector.subscribed();
		await before.send(booked(2n, APPLE));
		before.fail(new Error("The connector went away"));
		// The worker waits before it subscribes again, and its timer doesn't keep Node running, but this one does
		const after = await t.waitFor(() => connector.subscribed(), TIMEOUT);
		assert.equal(after.from, 2n);
		assert.deepEqual(failures, ["recordTrades"]);
	},
);

await test(
	"a batch for a trigger that the app doesn't have is skipped, and fails nothing",
	TIMEOUT,
	async () => {
		// A deploy has removed it, but the old worker still sends its changes
		const { connector, failures, startWorker } = setUp(
			{ recordTrades: recordIn([]) },
			{},
		);
		startWorker();
		const subscription = await connector.subscribed();
		await subscription.send(booked(2n, APPLE));
		assert.deepEqual(failures, []);
	},
);

await test(
	"dates and bigints reach the app's code as a Date and a bigint, in every kind of change",
	TIMEOUT,
	async () => {
		const received: TradeChanges[] = [];
		const recordTrades = trigger({
			view: trades,
			onResync,
			handler: (_ctx, changes) => {
				received.push(changes);
			},
		});
		const { connector, startWorker } = setUp({ recordTrades });
		startWorker();
		const subscription = await connector.subscribed();
		await subscription.send({
			timestamp: 2n,
			restarted: false,
			changes: {
				inserts: [APPLE],
				updates: [
					{
						row: [2, "MSFT", "75", "2026-12-30T14:45:00+00:00"],
						oldRow: MICROSOFT,
					},
				],
				deletes: [NVIDIA],
			},
		});
		assert.deepEqual(received, [
			{
				inserts: [trade(1, "AAPL", 100n, "2026-12-30T14:30:00Z")],
				updates: [
					{
						row: trade(2, "MSFT", 75n, "2026-12-30T14:45:00Z"),
						oldRow: trade(2, "MSFT", 50n, "2026-12-30T14:31:00Z"),
					},
				],
				deletes: [trade(3, "NVDA", 200n, "2026-12-30T14:32:00Z")],
			},
		]);
	},
);

await test(
	"a trigger that's stuck doesn't hold up another",
	TIMEOUT,
	async () => {
		const runs: string[] = [];
		const checkLimits = trigger({
			view: trades,
			onResync,
			handler: () => Promise.withResolvers().promise,
		});
		const { connector, startWorker } = setUp({
			checkLimits,
			recordTrades: recordIn(runs),
		});
		startWorker();
		const first = await connector.subscribed();
		const second = await connector.subscribed();
		// Only one of them ever finishes
		await Promise.race([
			first.send(booked(2n, APPLE)),
			second.send(booked(2n, APPLE)),
		]);
		assert.deepEqual(runs, ["AAPL"]);
	},
);

await test("nothing more runs once the triggers stop", TIMEOUT, async () => {
	const runs: string[] = [];
	const { connector, startWorker } = setUp({ recordTrades: recordIn(runs) });
	const stop = startWorker();
	const subscription = await connector.subscribed();
	await subscription.send(booked(2n, APPLE));
	stop();
	// There's nobody to send it to
	await assert.rejects(subscription.send(booked(3n, MICROSOFT)));
	assert.deepEqual(runs, ["AAPL"]);
});

// Everything a worker needs to run some triggers, all of which is still there when another one starts. Starting one
// returns the function that stops it. The jobs run on the app's latest triggers, which a deploy can change.
function setUp(triggers: Record<string, Trigger>, latest = triggers) {
	const connector = createConnector([APPLE, MICROSOFT]);
	const db = createDb(connector);
	// Counts their runs too, as the worker does
	const engine = createEngine(toJobs(countTriggers(latest), db));
	const failures: string[] = [];
	const metrics = {
		...createSubscriptionMetrics(Object.keys(triggers)),
		countFailure: (name: string) => {
			failures.push(name);
		},
	};
	return {
		connector,
		failures,
		startWorker: () =>
			startTriggers(triggers, connector, engine, HEARTBEAT_MS, metrics),
	};
}

// A trigger that adds to a list each time it runs, with the symbols of the new trades
function recordIn(runs: string[]) {
	return trigger({
		view: trades,
		onResync,
		handler: (_ctx, changes) => {
			runs.push(symbolsOf(changes));
		},
	});
}

function symbolsOf({ inserts }: TradeChanges): string {
	return inserts.map(({ symbol }) => symbol).join(", ");
}

// A batch with one new trade
function booked(time: bigint, row: RowValues): Batch<RowValues> {
	const changes = { inserts: [row], updates: [], deletes: [] };
	return { timestamp: time, restarted: false, changes };
}

// A batch with no changes, such as the first one, or a heartbeat
function empty(time: bigint): Batch<RowValues> {
	const changes = { inserts: [], updates: [], deletes: [] };
	return { timestamp: time, restarted: false, changes };
}

// A trade as the app's code gets it
function trade(id: number, symbol: string, quantity: bigint, time: string) {
	return { id, symbol, quantity, booked_at: new Date(time) };
}
