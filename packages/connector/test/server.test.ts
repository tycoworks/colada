import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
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

await test("a query sends its rows, then ends", async () => {
	const { client, stop } = await start(dummy);
	const received = [];
	for await (const { rows } of client.query({ sql: SQL })) {
		received.push(rows.map(valuesOf));
	}
	assert.deepEqual(received, [ROWS]);
	stop();
});

await test(
	"a subscription sends its rows as inserts, then each change",
	TIMEOUT,
	async () => {
		const { client, stop } = await start(dummy);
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
		stop();
	},
);

await test(
	"stopping the connector ends its subscriptions, and says it's unavailable",
	TIMEOUT,
	async () => {
		const { client, stop } = await start(dummy);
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
	async () => {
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
		stop();
	},
);
