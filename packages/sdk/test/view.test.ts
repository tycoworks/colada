// Describes a view as an app does. Only the compiler checks it.
import { sql } from "drizzle-orm";
import { integer, pgView } from "drizzle-orm/pg-core";
import { test } from "node:test";
import { trigger } from "../src/app/trigger.ts";

await test("a trigger only takes a view that's already in the database", () => {
	const trades = pgView("trades", { id: integer().primaryKey() });
	const run = () => undefined;
	trigger({ view: trades.existing(), handler: run, onResync: run });
	const written = trades.as(sql`select id from orders`);
	// @ts-expect-error the app gives its SQL, so it may not be there
	trigger({ view: written, handler: run, onResync: run });
});
