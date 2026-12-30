// Reads as app code does, with a stand-in for the connector
import { view } from "@tycoworks/colada-sdk";
import { eq, sql } from "drizzle-orm";
import { bigint, text } from "drizzle-orm/pg-core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDb } from "../src/core/query.ts";
import { createConnector } from "./connector.ts";

const trades = view("trades", {
	id: bigint({ mode: "bigint" }).primaryKey(),
	symbol: text(),
});

await test("a query gives the rows that its view describes", async () => {
	const db = createDb(createConnector([["1", "AAPL"]]));
	const rows = await db.select().from(trades).where(eq(trades.id, 1n));
	assert.deepEqual(rows, [{ id: 1n, symbol: "AAPL" }]);
});

await test("a query can have a piece of the app's own SQL in it", async () => {
	const db = createDb(createConnector([["aapl"]]));
	const symbol = sql<string>`lower(${trades.symbol})`;
	const rows = await db.select({ symbol }).from(trades);
	assert.deepEqual(rows, [{ symbol: "aapl" }]);
});

await test("a query can select from the app's own SQL", async (t) => {
	const connector = createConnector([["AAPL", "2"]]);
	const queries = t.mock.method(connector, "query");
	const latest = sql`(select symbol, max(id) as id from ${trades} group by symbol) as latest`;
	const rows = await createDb(connector)
		.select({ symbol: sql<string>`symbol`, id: sql`id`.mapWith(trades.id) })
		.from(latest);
	assert.deepEqual(rows, [{ symbol: "AAPL", id: 2n }]);
	assert.match(
		queries.mock.calls[0].arguments[0].sql,
		/ from \(select symbol, max\(id\) as id from "trades" group by symbol\) as latest$/,
	);
});
