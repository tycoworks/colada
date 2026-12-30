import assert from "node:assert/strict";
import { test } from "node:test";
import { toBatches, type Timestamp } from "../src/database/changes.ts";
import {
	InvalidStatementError,
	type Batch,
	type Row,
} from "../src/database/types.ts";

// What changes at one timestamp, in a subscription to an id, a symbol, and a quantity
function at(
	timestamp: number,
	{ added = [], removed = [] }: { added?: Row[]; removed?: Row[] } = {},
): Timestamp {
	return {
		timestamp: BigInt(timestamp),
		columns: ["id", "symbol", "quantity"],
		added,
		removed,
	};
}

const ID = ["id"];

// The batches that come of some timestamps
async function batchesOf(
	timestamps: Timestamp[],
	key = ID,
	restarted = false,
	heartbeatMs?: number,
): Promise<Batch[]> {
	return Array.fromAsync(
		toBatches(inTurn(timestamps), key, restarted, heartbeatMs),
	);
}

async function* inTurn(timestamps: Timestamp[]): AsyncGenerator<Timestamp> {
	for (const timestamp of timestamps) {
		yield await Promise.resolve(timestamp);
	}
}

// What changes after a subscription that starts with no rows
async function changesOf(rows: { added?: Row[]; removed?: Row[] }, key = ID) {
	const [, ...batches] = await batchesOf([at(1), at(2, rows)], key);
	return batches.map(({ inserts, updates, deletes }) => ({
		inserts,
		updates,
		deletes,
	}));
}

await test("the first batch has its rows as inserts", async () => {
	const rows = [
		[1, "AAPL", 100],
		[2, "MSFT", 50],
	];
	assert.deepEqual(await batchesOf([at(1, { added: rows })]), [
		{
			timestamp: 1n,
			restarted: false,
			inserts: rows,
			updates: [],
			deletes: [],
		},
	]);
});

await test("the first batch comes even with no rows", async () => {
	const batches = await batchesOf([at(1)]);
	assert.equal(batches.length, 1);
	assert.deepEqual(batches[0].inserts, []);
});

await test("only the first batch says that the subscription started again", async () => {
	const timestamps = [at(1), at(5, { added: [[1, "AAPL", 100]] })];
	const batches = await batchesOf(timestamps, ID, true);
	assert.deepEqual(
		batches.map(({ restarted }) => restarted),
		[true, false],
	);
});

await test("a later batch has its own timestamp", async () => {
	const batches = await batchesOf([
		at(1),
		at(5, { added: [[1, "AAPL", 100]] }),
	]);
	assert.deepEqual(batches[1], {
		timestamp: 5n,
		restarted: false,
		inserts: [[1, "AAPL", 100]],
		updates: [],
		deletes: [],
	});
});

await test("a later timestamp with no rows sends nothing", async () => {
	const batches = await batchesOf([at(1), at(2), at(3), at(4)]);
	assert.equal(batches.length, 1);
});

await test("a heartbeat is an empty batch, once the last batch is old enough", async () => {
	const timestamps = [
		at(1000),
		at(1999),
		// Due, a second after the first batch
		at(2000),
		at(2500, { added: [[1, "AAPL", 100]] }),
		at(3499),
		// Due, a second after the changes, and then a second after the last heartbeat
		at(3500),
		at(4499),
		at(4500),
		at(4501),
	];
	const batches = await batchesOf(timestamps, ID, false, 1000);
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

// Each change to one timestamp's rows, and what a caller gets for it
const cases: [
	string,
	{ added?: Row[]; removed?: Row[] },
	{ inserts?: unknown[]; updates?: unknown[]; deletes?: unknown[] },
][] = [
	[
		"a row that's added is an insert",
		{ added: [[1, "AAPL", 100]] },
		{ inserts: [[1, "AAPL", 100]] },
	],
	[
		"a row that's removed is a delete, with the values it had",
		{ removed: [[1, "AAPL", 100]] },
		{ deletes: [[1, "AAPL", 100]] },
	],
	[
		"a row that's removed and added is an update, with its new values and its old ones",
		{ removed: [[1, "AAPL", 100]], added: [[1, "AAPL", 150]] },
		{ updates: [{ row: [1, "AAPL", 150], oldRow: [1, "AAPL", 100] }] },
	],
	[
		"a value can change to null",
		{ removed: [[1, "AAPL", 100]], added: [[1, "AAPL", null]] },
		{ updates: [{ row: [1, "AAPL", null], oldRow: [1, "AAPL", 100] }] },
	],
	[
		"rows with different keys are changes of their own",
		{
			added: [
				[3, "MSFT", 5],
				[1, "AAPL", 15],
			],
			removed: [
				[1, "AAPL", 10],
				[2, "GOOG", 7],
			],
		},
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
	const rows = {
		removed: [[1, "AAPL", 100]],
		added: [
			[1, "AAPL", 150],
			[1, "MSFT", 50],
		],
	};
	const [{ inserts, updates }] = await changesOf(rows, ["id", "symbol"]);
	assert.deepEqual(inserts, [[1, "MSFT", 50]]);
	assert.deepEqual(updates, [
		{ row: [1, "AAPL", 150], oldRow: [1, "AAPL", 100] },
	]);
});

await test("a null in a key isn't the text null", async () => {
	const rows = { removed: [[1, null, 100]], added: [[1, "null", 100]] };
	const [{ inserts, deletes }] = await changesOf(rows, ["symbol"]);
	assert.deepEqual(inserts, [[1, "null", 100]]);
	assert.deepEqual(deletes, [[1, null, 100]]);
});

await test("a statement with one row, such as a total, needs no key", async () => {
	const rows = { removed: [[1, "AAPL", 100]], added: [[2, "AAPL", 150]] };
	const [{ updates }] = await changesOf(rows, []);
	assert.deepEqual(updates, [
		{ row: [2, "AAPL", 150], oldRow: [1, "AAPL", 100] },
	]);
});

const SHARED = [
	[1, "AAPL", 100],
	[1, "MSFT", 50],
];
const COPIES = [
	[1, "AAPL", 100],
	[1, "AAPL", 100],
];

const notUnique: [string, { added?: Row[]; removed?: Row[] }][] = [
	["two rows added", { added: SHARED }],
	["two rows removed", { removed: SHARED }],
	["two copies of a row", { added: COPIES }],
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
		batchesOf([at(1)], ["id", "status"]),
		new InvalidStatementError(
			"The key has column 'status', which the statement doesn't select",
		),
	);
});
