import { create } from "@bufbuild/protobuf";
import { Code, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import {
	ConnectorService,
	Direction,
	Operation,
	SelectionSchema,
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

await test("a query sends the source's rows as inserts, then ends", async () => {
	const { client, stop } = await start(dummy);
	const received = [];
	for await (const { changes } of client.query({ source: "positions" })) {
		received.push(
			changes.map(({ operation, row }) => [operation, row?.symbol]),
		);
	}
	assert.deepEqual(received, [
		[
			[Operation.INSERT, "AAPL"],
			[Operation.INSERT, "MSFT"],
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
		for await (const { changes } of client.subscribe({ source: "positions" })) {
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
		async *subscribe(_source, _selection, signal) {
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
		const responses = client.subscribe({}, { signal: call.signal });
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
				for await (const { changes } of client.subscribe({})) {
					assert.equal(changes.length, 2);
					stop();
				}
			},
			{ code: Code.Unavailable },
		);
	},
);

await test("the source and the whole selection reach the database", async () => {
	const calls: unknown[] = [];
	const { client, stop } = await start({
		...dummy,
		query(source, selection, signal) {
			calls.push([source, selection]);
			return dummy.query(source, selection, signal);
		},
	});
	const selection = create(SelectionSchema, {
		columns: ["symbol"],
		relationships: { trades: { where: { quantity: { _gt: 0 } }, limit: 2n } },
		orderBy: [{ column: "symbol", direction: Direction.DESC }],
	});
	for await (const { changes } of client.query({
		source: "positions",
		selection,
	})) {
		assert.equal(changes.length, 2);
	}
	assert.deepEqual(calls, [["positions", selection]]);
	stop();
});
