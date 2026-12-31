// Describes functions as an app does. Only the compiler checks it.
import {
	bigint,
	integer,
	jsonb,
	numeric,
	pgEnum,
	serial,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { test } from "node:test";
import { app } from "../src/app/app.ts";
import { fn } from "../src/app/fn.ts";

const side = pgEnum("side", { Buy: "buy", Sell: "sell" } as const);

interface Trade {
	id: string;
	side: "buy" | "sell";
	price: number;
	quantity: bigint;
	booked_at: Date;
	tags: string[];
	details: { desk: string };
	note?: string | null;
}

const book = (trade: Trade) => trade.id;

const args = {
	id: text().notNull(),
	side: side().notNull(),
	price: numeric({ mode: "number" }).notNull(),
	quantity: bigint({ mode: "bigint" }).notNull(),
	booked_at: timestamp().notNull(),
	tags: text().array().notNull(),
	details: jsonb().$type<{ desk: string }>().notNull(),
	note: text(),
};

await test("a function's arguments have their columns' types", () => {
	fn({ args, handler: (_ctx, trade) => book(trade) });
	fn({
		args: { ...args, id: text() },
		// @ts-expect-error the id can be null
		handler: (_ctx, trade) => book(trade),
	});
	fn({
		args,
		// @ts-expect-error there's no such argument
		handler: (_ctx, trade) => typeof trade.symbol,
	});
});

await test("an app can have functions with different arguments, or with none", () => {
	const bookTrade = fn({ args, handler: (_ctx, trade) => book(trade) });
	const cancelTrade = fn({
		args: { id: integer().notNull() },
		handler: (_ctx, { id }) => id,
	});
	const countTrades = fn({ handler: () => 0 });
	app({
		name: "trades",
		api: { functions: { bookTrade, cancelTrade, countTrades } },
	});
});

await test("an argument can't have a default, since nothing would use it", () => {
	const handler = () => undefined;
	// @ts-expect-error it has one
	fn({ args: { quantity: integer().default(1) }, handler });
	// @ts-expect-error the database would fill it in
	fn({ args: { id: serial() }, handler });
});
