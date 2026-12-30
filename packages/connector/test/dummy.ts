// A stand-in for a database, which answers any SQL with the same two positions
import { setTimeout } from "node:timers/promises";
import type { Database, Row } from "../src/database/types.ts";

const PRICE_INTERVAL_MS = 1000;

const APPLE_PRICE = 230;

const ROWS = [apple(APPLE_PRICE), [2, "MSFT", 50, 410]];

export const dummy: Database = {
	query: () => Promise.resolve(ROWS),

	// A new price for Apple every second
	async *subscribe(_subscription, signal) {
		yield {
			timestamp: now(),
			restarted: false,
			inserts: ROWS,
			updates: [],
			deletes: [],
		};
		let price = APPLE_PRICE;
		while (true) {
			await setTimeout(PRICE_INTERVAL_MS, undefined, { signal });
			const oldRow = apple(price);
			price += 0.25;
			yield {
				timestamp: now(),
				restarted: false,
				inserts: [],
				updates: [{ row: apple(price), oldRow }],
				deletes: [],
			};
		}
	},

	check: () => Promise.resolve(),
};

function apple(price: number): Row {
	return [1, "AAPL", 100, price];
}

function now() {
	return BigInt(Date.now());
}
