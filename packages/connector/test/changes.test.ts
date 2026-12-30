import pg from "pg";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	toBatches,
	type Fetched,
	type SubscribeRow,
} from "../src/database/changes.ts";
import { InvalidStatementError, type Batch } from "../src/database/types.ts";

const { builtins } = pg.types;

// What Materialize sends for a subscription to an id, a symbol, and a quantity
const fields = [
	{ name: "mz_timestamp", dataTypeID: builtins.NUMERIC },
	{ name: "mz_progressed", dataTypeID: builtins.BOOL },
	{ name: "mz_diff", dataTypeID: builtins.INT8 },
	{ name: "id", dataTypeID: builtins.INT4 },
	{ name: "symbol", dataTypeID: builtins.TEXT },
	{ name: "quantity", dataTypeID: builtins.INT4 },
];

type Values = (string | null)[];

function added(timestamp: number, ...values: Values): SubscribeRow {
	return [String(timestamp), "f", "1", ...values];
}

function removed(timestamp: number, ...values: Values): SubscribeRow {
	return [String(timestamp), "f", "-1", ...values];
}

function progress(timestamp: number): SubscribeRow {
	return [String(timestamp), "t", null, null, null, null];
}

const ID = ["id"];

// The batches that come of some fetches, one list of rows for each
async function batchesOf(
	fetches: SubscribeRow[][],
	key = ID,
): Promise<Batch[]> {
	const batches = [];
	for await (const batch of toBatches(fetched(fetches), key, false)) {
		batches.push(batch);
	}
	return batches;
}

async function* fetched(fetches: SubscribeRow[][]): AsyncGenerator<Fetched> {
	for (const rows of fetches) {
		yield await Promise.resolve({ fields, rows });
	}
}

// What changes at timestamp 2, after a subscription that starts with no rows
async function changesOf(rows: SubscribeRow[], key = ID) {
	const [, ...batches] = await batchesOf([[progress(1), ...rows]], key);
	return batches.map(({ inserts, updates, deletes }) => ({
		inserts,
		updates,
		deletes,
	}));
}

await test("the first batch has its rows as inserts", async () => {
	const batches = await batchesOf([
		[
			progress(1),
			added(1, "1", "AAPL", "100"),
			added(1, "2", "MSFT", "50"),
			progress(2),
		],
	]);
	assert.deepEqual(batches, [
		{
			timestamp: 1n,
			restarted: false,
			inserts: [
				[1, "AAPL", 100],
				[2, "MSFT", 50],
			],
			updates: [],
			deletes: [],
		},
	]);
});

await test("the first batch comes even with no rows", async () => {
	const batches = await batchesOf([[progress(1), progress(2)]]);
	assert.equal(batches.length, 1);
	assert.deepEqual(batches[0].inserts, []);
});

await test("only the first batch says that the subscription started again", async () => {
	const fetches = [[progress(1), added(5, "1", "AAPL", "100"), progress(6)]];
	const batches = await Array.fromAsync(toBatches(fetched(fetches), ID, true));
	assert.deepEqual(
		batches.map(({ restarted }) => restarted),
		[true, false],
	);
});

await test("a later batch has its own timestamp", async () => {
	const batches = await batchesOf([
		[progress(1), added(5, "1", "AAPL", "100"), progress(6)],
	]);
	assert.deepEqual(batches[1], {
		timestamp: 5n,
		restarted: false,
		inserts: [[1, "AAPL", 100]],
		updates: [],
		deletes: [],
	});
});

await test("a batch waits until its timestamp is complete", async () => {
	let complete = false;
	async function* fetches(): AsyncGenerator<Fetched> {
		yield { fields, rows: [progress(1), added(1, "1", "AAPL", "100")] };
		// Progress that has only reached the timestamp doesn't complete it
		yield { fields, rows: [progress(1)] };
		yield { fields, rows: [added(1, "2", "MSFT", "50")] };
		complete = true;
		yield await Promise.resolve({ fields, rows: [progress(2)] });
	}
	for await (const { inserts } of toBatches(fetches(), ID, false)) {
		assert.ok(complete);
		assert.equal(inserts.length, 2);
	}
});

await test("each timestamp in a fetch is a batch of its own, in order", async () => {
	const batches = await batchesOf([
		[
			progress(1),
			added(2, "1", "AAPL", "100"),
			added(3, "2", "MSFT", "50"),
			progress(4),
		],
	]);
	assert.deepEqual(
		batches.map(({ timestamp }) => timestamp),
		[1n, 2n, 3n],
	);
});

await test("progress with no changes sends nothing", async () => {
	const batches = await batchesOf([
		[progress(1), progress(2)],
		[progress(3)],
		[progress(4)],
	]);
	assert.equal(batches.length, 1);
});

await test("a heartbeat is an empty batch, once the last batch is old enough", async () => {
	const fetches = [
		[progress(1000), progress(1999)],
		// Due, a second after the first batch
		[progress(2000)],
		[added(2500, "1", "AAPL", "100")],
		// Due, a second after the changes, and then a second after the last heartbeat
		[progress(3499), progress(3500), progress(4499), progress(4500)],
		// Completes the one before
		[progress(4501)],
	];
	const batches = await Array.fromAsync(
		toBatches(fetched(fetches), ID, false, 1000),
	);
	assert.deepEqual(
		batches.map(({ timestamp, inserts }) => [timestamp, inserts.length]),
		[
			[1000n, 0],
			[2000n, 0],
			[2500n, 1],
			[3500n, 0],
			[4500n, 0],
		],
	);
});

await test("a subscription that ends sends the rows it still holds", async () => {
	const batches = await batchesOf([
		[progress(1), added(1, "1", "AAPL", "100")],
	]);
	assert.deepEqual(batches[0].inserts, [[1, "AAPL", 100]]);
});

// Each change to one timestamp's rows, and what a caller gets for it
const cases: [
	string,
	SubscribeRow[],
	{ inserts?: unknown[]; updates?: unknown[]; deletes?: unknown[] },
][] = [
	[
		"a row that's added is an insert",
		[added(2, "1", "AAPL", "100")],
		{ inserts: [[1, "AAPL", 100]] },
	],
	[
		"a row that's removed is a delete, with the values it had",
		[removed(2, "1", "AAPL", "100")],
		{ deletes: [[1, "AAPL", 100]] },
	],
	[
		"a row that's removed then added is an update, with its new values and its old ones",
		[removed(2, "1", "AAPL", "100"), added(2, "1", "AAPL", "150")],
		{ updates: [{ row: [1, "AAPL", 150], oldRow: [1, "AAPL", 100] }] },
	],
	[
		"a row that's added then removed is the same update",
		[added(2, "1", "AAPL", "150"), removed(2, "1", "AAPL", "100")],
		{ updates: [{ row: [1, "AAPL", 150], oldRow: [1, "AAPL", 100] }] },
	],
	[
		"a value can change to null",
		[removed(2, "1", "AAPL", "100"), added(2, "1", "AAPL", null)],
		{ updates: [{ row: [1, "AAPL", null], oldRow: [1, "AAPL", 100] }] },
	],
	[
		"rows with different keys are changes of their own",
		[
			added(2, "3", "MSFT", "5"),
			removed(2, "1", "AAPL", "10"),
			added(2, "1", "AAPL", "15"),
			removed(2, "2", "GOOG", "7"),
		],
		{
			inserts: [[3, "MSFT", 5]],
			updates: [{ row: [1, "AAPL", 15], oldRow: [1, "AAPL", 10] }],
			deletes: [[2, "GOOG", 7]],
		},
	],
];

for (const [name, rows, changes] of cases) {
	await test(name, async () => {
		const none = { inserts: [], updates: [], deletes: [] };
		assert.deepEqual(await changesOf(rows), [{ ...none, ...changes }]);
	});
}

await test("a key can be several columns", async () => {
	const rows = [
		removed(2, "1", "AAPL", "100"),
		added(2, "1", "AAPL", "150"),
		added(2, "1", "MSFT", "50"),
	];
	const [{ inserts, updates }] = await changesOf(rows, ["id", "symbol"]);
	assert.deepEqual(inserts, [[1, "MSFT", 50]]);
	assert.deepEqual(updates, [
		{ row: [1, "AAPL", 150], oldRow: [1, "AAPL", 100] },
	]);
});

await test("a null in a key isn't the text null", async () => {
	const rows = [removed(2, "1", null, "100"), added(2, "1", "null", "100")];
	const [{ inserts, deletes }] = await changesOf(rows, ["symbol"]);
	assert.deepEqual(inserts, [[1, "null", 100]]);
	assert.deepEqual(deletes, [[1, null, 100]]);
});

await test("a statement with one row, such as a total, needs no key", async () => {
	const rows = [removed(2, "1", "AAPL", "100"), added(2, "2", "AAPL", "150")];
	const [{ updates }] = await changesOf(rows, []);
	assert.deepEqual(updates, [
		{ row: [2, "AAPL", 150], oldRow: [1, "AAPL", 100] },
	]);
});

const notUnique: [string, SubscribeRow[]][] = [
	[
		"two rows added",
		[added(2, "1", "AAPL", "100"), added(2, "1", "MSFT", "50")],
	],
	[
		"two rows removed",
		[removed(2, "1", "AAPL", "100"), removed(2, "1", "MSFT", "50")],
	],
	["two copies of a row", [["2", "f", "2", "1", "AAPL", "100"]]],
];

for (const [name, rows] of notUnique) {
	await test(`${name} with one key means it isn't unique`, async () => {
		await assert.rejects(
			changesOf(rows),
			new InvalidStatementError("The key (id) isn't unique"),
		);
	});
}

await test("a key can't name a column the statement doesn't have", async () => {
	await assert.rejects(
		batchesOf([[progress(1), progress(2)]], ["id", "status"]),
		new InvalidStatementError(
			"The key has column 'status', which the statement doesn't select",
		),
	);
});
