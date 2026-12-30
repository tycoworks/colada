// Describes views as an app does, and checks their keys, their schemas, and the types of their rows
import { getViewConfig, integer, pgView, text } from "drizzle-orm/pg-core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { trigger } from "../src/app/trigger.ts";
import { keyOf, schema, view, type Row } from "../src/app/view.ts";

const trades = view("trades", {
	id: integer("trade_id").primaryKey(),
	symbol: text(),
});

await test("a view's key is the column marked with .primaryKey(), by its name in the database", () => {
	assert.equal(keyOf(trades), "trade_id");
});

await test("a view can be in a schema", () => {
	const positions = schema("risk").view("positions", {
		id: integer("instrument_id").primaryKey(),
		symbol: text(),
	});
	assert.equal(getViewConfig(positions).schema, "risk");
	assert.equal(keyOf(positions), "instrument_id");
});

// Only the compiler checks the rest

await test("a view needs a key", () => {
	const columns = { id: integer(), symbol: text() };
	// @ts-expect-error no column is marked with .primaryKey()
	view("trades", columns);
	// @ts-expect-error no column is marked with .primaryKey()
	schema("risk").view("trades", columns);
});

await test("a trigger only takes a view that view() has checked for a key", () => {
	const plain = pgView("trades", { id: integer().primaryKey() }).existing();
	const run = () => undefined;
	// @ts-expect-error Drizzle's own type for a view can't say it has a key
	trigger({ view: plain, handler: run, onResync: run });
});

await test("a view's key is never null in its rows", () => {
	const row: Row<typeof trades> = { id: 1, symbol: null };
	// @ts-expect-error the key is never null
	row.id = null;
});
