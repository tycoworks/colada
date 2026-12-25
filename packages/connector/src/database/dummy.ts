// A stand-in for a database, which answers any SQL with the same two positions
import { setTimeout } from "node:timers/promises";
import { Operation, type Batch, type Change, type Database } from "./types.ts";

const PRICE_INTERVAL_MS = 1000;

const APPLE_PRICE = 230;

export const dummy: Database = {
	query: () => Promise.resolve(rows()),

	// A new price for Apple every second
	async *subscribe(_statement, _key, signal) {
		yield rows();
		let price = APPLE_PRICE;
		while (true) {
			await setTimeout(PRICE_INTERVAL_MS, undefined, { signal });
			price += 0.25;
			yield batch({ operation: Operation.UPDATE, row: apple(price) });
		}
	},
};

function rows(): Batch {
	return batch(
		{ operation: Operation.INSERT, row: apple(APPLE_PRICE) },
		{ operation: Operation.INSERT, row: [2, "MSFT", 50, 410] },
	);
}

// Its id, symbol, quantity, and price
function apple(price: number) {
	return [1, "AAPL", 100, price];
}

function batch(...changes: Change[]): Batch {
	return { timestamp: BigInt(Date.now()), changes };
}
