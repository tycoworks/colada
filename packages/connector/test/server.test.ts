import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { connectTo } from "@tycoworks/colada-common";
import assert from "node:assert/strict";
import { test } from "node:test";
import { dummy } from "./dummy.ts";
import { start, updateOf, valuesOf } from "./connector.ts";

const TIMEOUT = { timeout: 5000 };

const SQL = "select id, symbol, quantity, price from positions";

// The dummy's rows
const ROWS = [
	[1, "AAPL", 100, 230],
	[2, "MSFT", 50, 410],
];

await test("a query sends its rows, then ends", async (t) => {
	const { client, stop } = await start(dummy);
	t.after(stop);
	const received = [];
	for await (const { rows } of client.query({ sql: SQL })) {
		received.push(rows.map(valuesOf));
	}
	assert.deepEqual(received, [ROWS]);
});

await test(
	"a subscription sends its rows as inserts, then each change",
	TIMEOUT,
	async (t) => {
		const { client, stop } = await start(dummy);
		t.after(stop);
		const received = [];
		for await (const message of client.subscribe({ sql: SQL })) {
			received.push({
				inserts: message.inserts.map(valuesOf),
				updates: message.updates.map(updateOf),
				deletes: message.deletes.map(valuesOf),
			});
			if (received.length === 2) {
				break;
			}
		}
		assert.deepEqual(received, [
			{ inserts: ROWS, updates: [], deletes: [] },
			{
				inserts: [],
				updates: [
					{ row: [1, "AAPL", 100, 230.25], oldRow: [1, "AAPL", 100, 230] },
				],
				deletes: [],
			},
		]);
	},
);

await test(
	"stopping the connector ends its subscriptions, and says it's unavailable",
	TIMEOUT,
	async (t) => {
		const { client, stop } = await start(dummy);
		t.after(stop);
		await assert.rejects(
			async () => {
				for await (const { inserts } of client.subscribe({ sql: SQL })) {
					assert.equal(inserts.length, 2);
					stop();
				}
			},
			{ code: Code.Unavailable },
		);
	},
);

// Every kind of value that JSON has
const VALUES: JsonValue[] = ["AAPL", 0.25, true, null, [1, 2], { a: [null] }];

await test(
	"the SQL, its parameters, and the key reach the database, and everything in a batch comes back",
	TIMEOUT,
	async (t) => {
		const calls: unknown[] = [];
		const { client, stop } = await start({
			...dummy,
			query(statement) {
				calls.push(statement);
				return Promise.resolve([VALUES]);
			},
			async *subscribe(subscription) {
				calls.push(subscription);
				yield await Promise.resolve({
					timestamp: 1n,
					restarted: true,
					inserts: [VALUES],
					updates: [{ row: VALUES, oldRow: VALUES }],
					deletes: [VALUES],
				});
			},
		});
		t.after(stop);
		const params = VALUES.map((value) => fromJson(ValueSchema, value));
		for await (const { rows } of client.query({ sql: SQL, params })) {
			assert.deepEqual(rows.map(valuesOf), [VALUES]);
		}
		const subscription = client.subscribe({
			sql: SQL,
			params,
			key: ["id", "quantity"],
			from: 1n,
			heartbeatMs: 1000,
		});
		for await (const message of subscription) {
			assert.equal(message.timestamp, 1n);
			assert.equal(message.restarted, true);
			assert.deepEqual(message.inserts.map(valuesOf), [VALUES]);
			assert.deepEqual(message.updates.map(updateOf), [
				{ row: VALUES, oldRow: VALUES },
			]);
			assert.deepEqual(message.deletes.map(valuesOf), [VALUES]);
		}
		const statement = { sql: SQL, params: VALUES };
		const key = ["id", "quantity"];
		// The rows come first unless the caller says otherwise
		assert.deepEqual(calls, [
			statement,
			{ statement, key, snapshot: true, from: 1n, heartbeatMs: 1000 },
		]);
	},
);

await test(
	"a service's numbers and bytes reach the database as text, and null stays null",
	TIMEOUT,
	async (t) => {
		const calls: unknown[] = [];
		const { url, stop } = await start({
			...dummy,
			query({ params }) {
				calls.push(params);
				return Promise.resolve([]);
			},
		});
		t.after(stop);
		const params = [1n, NaN, Infinity, new Uint8Array([1, 255]), null];
		await connectTo(url).query({ sql: SQL, params });
		assert.deepEqual(calls, [["1", "NaN", "Infinity", "\\x01ff", null]]);
	},
);

await test(
	"all of a service's subscription reaches the database, and all of each batch reaches the service",
	TIMEOUT,
	async (t) => {
		const calls: unknown[] = [];
		const changes = {
			inserts: [[1, "AAPL"]],
			updates: [{ row: [2, "MSFT"], oldRow: [2, "msft"] }],
			deletes: [[3, "NVDA"]],
		};
		const { url, stop } = await start({
			...dummy,
			async *subscribe(subscription) {
				calls.push(subscription);
				yield await Promise.resolve({
					timestamp: 5n,
					restarted: true,
					...changes,
				});
			},
		});
		t.after(stop);
		const subscription = {
			statement: { sql: SQL, params: [] },
			key: ["id"],
			snapshot: false,
			from: 4n,
			heartbeatMs: 1000,
		};
		const batches = await Array.fromAsync(
			connectTo(url).subscribe(subscription),
		);
		assert.deepEqual(calls, [subscription]);
		assert.deepEqual(batches, [{ timestamp: 5n, restarted: true, changes }]);
	},
);

await test(
	"a service's subscription fails if the connector stops, and just ends if the service leaves",
	TIMEOUT,
	async (t) => {
		const { url, stop } = await start(dummy);
		t.after(stop);
		const follow = async (onBatch: () => void, signal?: AbortSignal) => {
			const batches = connectTo(url).subscribe(
				{ statement: { sql: SQL, params: [] }, key: ["id"], snapshot: true },
				signal,
			);
			for await (const { changes } of batches) {
				assert.equal(changes.inserts.length, 2);
				onBatch();
			}
		};
		const leaving = new AbortController();
		await follow(() => {
			leaving.abort();
		}, leaving.signal);
		await assert.rejects(follow(stop), { code: Code.Unavailable });
	},
);
