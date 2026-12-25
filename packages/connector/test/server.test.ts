import { fromJson, toJson, type JsonValue } from "@bufbuild/protobuf";
import { ListValueSchema, ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import {
	ConnectorService,
	Operation,
	type Change,
} from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import { serve } from "../src/api/server.ts";
import { dummy } from "../src/database/dummy.ts";
import type { Database } from "../src/database/types.ts";

const TIMEOUT = { timeout: 5000 };

let port = 50051;

// A connector on a port of its own, with a client to call it
async function start(database: Database) {
	port += 1;
	const stop = await serve(port, database);
	const transport = createGrpcTransport({
		baseUrl: `http://localhost:${String(port)}`,
	});
	return { stop, client: createClient(ConnectorService, transport) };
}

// A row's values, out of the messages that carry them
function valuesOf({ row }: Change) {
	assert(row);
	return toJson(ListValueSchema, row);
}

const SQL = "select id, symbol, quantity, price from positions";

await test("a query sends its rows as inserts, then ends", async () => {
	const { client, stop } = await start(dummy);
	const received = [];
	for await (const { changes } of client.query({ sql: SQL })) {
		received.push(
			changes.map((change) => [change.operation, valuesOf(change)]),
		);
	}
	assert.deepEqual(received, [
		[
			[Operation.INSERT, [1, "AAPL", 100, 230]],
			[Operation.INSERT, [2, "MSFT", 50, 410]],
		],
	]);
	stop();
});

await test(
	"a subscription sends the rows as inserts, then each change",
	TIMEOUT,
	async () => {
		const { client, stop } = await start(dummy);
		const received = [];
		for await (const { changes } of client.subscribe({ sql: SQL })) {
			received.push(changes.map(({ operation }) => operation));
			if (received.length === 2) {
				break;
			}
		}
		assert.deepEqual(received, [
			[Operation.INSERT, Operation.INSERT],
			[Operation.UPDATE],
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
			yield { timestamp: 1n, changes: [] };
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
				for await (const { changes } of responses) {
					assert.deepEqual(changes, []);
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
				for await (const { changes } of client.subscribe({ sql: SQL })) {
					assert.equal(changes.length, 2);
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
		const batch = {
			timestamp: 1n,
			changes: [{ operation: Operation.INSERT, row: VALUES }],
		};
		const { client, stop } = await start({
			query(statement) {
				calls.push([statement]);
				return Promise.resolve(batch);
			},
			async *subscribe(statement, key) {
				calls.push([statement, key]);
				yield await Promise.resolve(batch);
			},
		});
		const params = VALUES.map((value) => fromJson(ValueSchema, value));
		const responses = [
			client.query({ sql: SQL, params }),
			client.subscribe({ sql: SQL, params, key: [0, 2] }),
		];
		for (const response of responses) {
			for await (const { timestamp, changes } of response) {
				assert.equal(timestamp, 1n);
				assert.deepEqual(changes.map(valuesOf), [VALUES]);
			}
		}
		const statement = { sql: SQL, params: VALUES };
		assert.deepEqual(calls, [[statement], [statement, [0, 2]]]);
		stop();
	},
);
