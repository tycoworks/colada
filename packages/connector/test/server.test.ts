import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import { dummy } from "./dummy.ts";
import type { Database } from "../src/database/types.ts";
import { start, valuesOf } from "./connector.ts";

const TIMEOUT = { timeout: 5000 };

const SQL = "select id, symbol, quantity, price from positions";

// What the dummy says it selects
const COLUMNS = [
	["id", "int4"],
	["symbol", "text"],
	["quantity", "int4"],
	["price", "float8"],
];
const ROWS = [
	[1, "AAPL", 100, 230],
	[2, "MSFT", 50, 410],
];

await test("a query sends its columns and rows, then ends", async () => {
	const { client, stop } = await start(dummy);
	const received = [];
	for await (const { columns, rows } of client.query({ sql: SQL })) {
		received.push([
			columns.map(({ name, type }) => [name, type]),
			rows.map(valuesOf),
		]);
	}
	assert.deepEqual(received, [[COLUMNS, ROWS]]);
	stop();
});

await test(
	"a subscription sends its columns once, with the rows as inserts, then each change",
	TIMEOUT,
	async () => {
		const { client, stop } = await start(dummy);
		const received = [];
		for await (const message of client.subscribe({ sql: SQL })) {
			received.push({
				columns: message.columns.map(({ name, type }) => [name, type]),
				inserts: message.inserts.map(valuesOf),
				updates: message.updates.map(valuesOf),
				deletes: message.deletes.map(valuesOf),
			});
			if (received.length === 2) {
				break;
			}
		}
		assert.deepEqual(received, [
			{ columns: COLUMNS, inserts: ROWS, updates: [], deletes: [] },
			{
				columns: [],
				inserts: [],
				updates: [[1, "AAPL", 100, 230.25]],
				deletes: [],
			},
		]);
		stop();
	},
);

// A database whose rows never change, and which says when a subscription to it ends
const quiet = () => {
	const events = new EventEmitter();
	const database: Database = {
		...dummy,
		async *subscribe(_statement, _key, signal) {
			yield {
				columns: [],
				timestamp: 1n,
				inserts: [],
				updates: [],
				deletes: [],
			};
			await once(signal, "abort");
			events.emit("ended");
		},
	};
	return { database, ended: once(events, "ended") };
};

await test(
	"a caller leaving ends its subscription, even when no row is changing",
	TIMEOUT,
	async () => {
		const { database, ended } = quiet();
		const { client, stop } = await start(database);
		const call = new AbortController();
		const responses = client.subscribe({ sql: SQL }, { signal: call.signal });
		await assert.rejects(
			async () => {
				for await (const { inserts } of responses) {
					assert.deepEqual(inserts, []);
					call.abort();
				}
			},
			{ code: Code.Canceled },
		);
		await ended;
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
	"the SQL, its parameters, and the key reach the database, and every kind of value comes back",
	TIMEOUT,
	async () => {
		const calls: unknown[] = [];
		const { client, stop } = await start({
			query(statement) {
				calls.push([statement]);
				return Promise.resolve({ columns: [], rows: [VALUES] });
			},
			async *subscribe(statement, key) {
				calls.push([statement, key]);
				yield await Promise.resolve({
					columns: [],
					timestamp: 1n,
					inserts: [VALUES],
					updates: [VALUES],
					deletes: [VALUES],
				});
			},
		});
		const params = VALUES.map((value) => fromJson(ValueSchema, value));
		for await (const { rows } of client.query({ sql: SQL, params })) {
			assert.deepEqual(rows.map(valuesOf), [VALUES]);
		}
		const subscription = client.subscribe({ sql: SQL, params, key: [0, 2] });
		for await (const message of subscription) {
			assert.equal(message.timestamp, 1n);
			assert.deepEqual(message.inserts.map(valuesOf), [VALUES]);
			assert.deepEqual(message.updates.map(valuesOf), [VALUES]);
			assert.deepEqual(message.deletes.map(valuesOf), [VALUES]);
		}
		const statement = { sql: SQL, params: VALUES };
		assert.deepEqual(calls, [[statement], [statement, [0, 2]]]);
		stop();
	},
);

await test(
	"a view that schema.yaml doesn't list is refused",
	TIMEOUT,
	async () => {
		const { client, stop } = await start(dummy);
		const request = { from: "secrets" };
		for (const call of [client.query(request), client.subscribe(request)]) {
			await assert.rejects(Array.fromAsync<unknown>(call), {
				code: Code.InvalidArgument,
				rawMessage: "schema.yaml has no source 'secrets'",
			});
		}
		stop();
	},
);
