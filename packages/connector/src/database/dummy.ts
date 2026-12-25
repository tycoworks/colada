// A stand-in for a database, which answers every call with the same two positions
import { setTimeout } from "node:timers/promises";
import { Operation, type Batch, type Change, type Database } from "./types.ts";

const PRICE_INTERVAL_MS = 1000;

const apple = {
	instrument_id: 1,
	symbol: "AAPL",
	net_position: 100,
	latest_price: 230,
};
const microsoft = {
	instrument_id: 2,
	symbol: "MSFT",
	net_position: 50,
	latest_price: 410,
};

export const dummy: Database = {
	query: () => Promise.resolve(rows()),

	// A new price for Apple every second
	async *subscribe(_source, _selection, signal) {
		yield rows();
		let price = apple.latest_price;
		while (true) {
			await setTimeout(PRICE_INTERVAL_MS, undefined, { signal });
			price += 0.25;
			yield batch(change(Operation.UPDATE, { ...apple, latest_price: price }));
		}
	},
};

function rows(): Batch {
	return batch(
		change(Operation.INSERT, apple),
		change(Operation.INSERT, microsoft),
	);
}

function batch(...changes: Change[]): Batch {
	return { timestamp: BigInt(Date.now()), changes };
}

function change(operation: Operation, row: typeof apple): Change {
	return {
		operation,
		keys: [{ kind: { case: "numberValue", value: row.instrument_id } }],
		row,
	};
}
