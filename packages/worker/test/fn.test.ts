// Calls functions as the worker does, with what a client can send as JSON
import type { Args } from "@tycoworks/colada-sdk";
import {
	bigint,
	integer,
	jsonb,
	pgEnum,
	text,
	timestamp,
	vector,
} from "drizzle-orm/pg-core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { toSchema } from "../src/core/args.ts";
import { fn } from "../src/core/fn.ts";
import { createDb } from "../src/core/query.ts";
import { countFunctions } from "../src/metrics.ts";
import { createConnector } from "./connector.ts";

const side = pgEnum("side", { Buy: "buy", Sell: "sell" } as const);

const TIME = "2026-12-30T14:30:00Z";

await test("each argument reaches the app's code as the value its column describes", async () => {
	const args = {
		id: text("trade_id").notNull(),
		side: side().notNull(),
		quantity: bigint({ mode: "bigint" }).notNull(),
		booked_at: timestamp({ withTimezone: true }).notNull(),
		settles_on: timestamp().notNull(),
		tags: text().array().notNull(),
		fills: timestamp().array("[][]").notNull(),
		details: jsonb().notNull(),
	};
	const sent = {
		id: "t1",
		side: "buy",
		// More than a number can hold
		quantity: "9007199254740993",
		booked_at: "2026-12-30T16:30:00+02:00",
		settles_on: "2026-12-31",
		tags: ["large"],
		fills: [[TIME], []],
		details: { desk: "rates", booked_at: TIME },
	};
	assert.deepEqual(await call(args, sent), {
		...sent,
		quantity: 9007199254740993n,
		booked_at: new Date(TIME),
		settles_on: new Date("2026-12-31T00:00:00Z"),
		fills: [[new Date(TIME)], []],
	});
});

await test("an argument can be null or left out, unless its column has .notNull()", async () => {
	const args = { note: text(), booked_at: timestamp(), quantity: integer() };
	const sent = { note: null, booked_at: null };
	assert.deepEqual(await call(args, sent), sent);
	for (const column of [text(), timestamp(), jsonb(), text().array()]) {
		await refuses(column.notNull(), null);
		await refuses(column.notNull(), undefined);
	}
});

await test("a value that doesn't fit its column is refused", async () => {
	await refuses(integer(), "100");
	await refuses(integer(), 1.5);
	await refuses(side(), "hold");
	await refuses(text().array(), "large");
	await refuses(text().array(), [1]);
	await refuses(vector({ dimensions: 3 }), [1, 2]);
});

await test("a date is only made from text that is one", async () => {
	const wrong = ["", "2026-02-30", "2026-12-30T14:30:00", "trade 1", 0, true];
	for (const value of [...wrong, [TIME]]) {
		await refuses(timestamp(), value);
	}
	await refuses(timestamp().array(), [TIME, null]);
});

await test("a bigint is only made from text that is a whole number", async () => {
	for (const value of ["", " ", "1.5", "0x10", 5, true, []]) {
		await refuses(bigint({ mode: "bigint" }), value);
	}
	// More than the column can hold
	await refuses(bigint({ mode: "bigint" }), "9223372036854775808");
	await refuses(bigint({ mode: "bigint" }).array(), ["1", ""]);
});

await test("an argument that the function doesn't have is refused", async () => {
	await assert.rejects(call({ note: text() }, { nota: "hi" }), /nota/);
	await assert.rejects(call({}, { nota: "hi" }), /nota/);
});

await test("a function that needs no arguments can be called with nothing", async () => {
	assert.deepEqual(await call({}, undefined), {});
	assert.deepEqual(await call({ note: text() }, undefined), {});
	await assert.rejects(call({ id: text().notNull() }, undefined), /id/);
});

// Calls a function that gives back its arguments. A client that sends nothing sends undefined.
async function call(args: Args, sent: unknown): Promise<unknown> {
	// Counts the run too, as the worker does
	const { echo } = countFunctions({
		echo: { args, handler: (_ctx, values) => values },
	});
	const db = createDb(createConnector([]));
	return fn(echo, db, toSchema(args).parse(sent));
}

// Checks that a value is refused for a column, with a message that names the argument
async function refuses(column: Args[string], value: unknown): Promise<void> {
	await assert.rejects(
		call({ booking: column }, { booking: value }),
		/booking/,
	);
}
