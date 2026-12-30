// The hello app with trades, which have an enum and reference their positions by key, and limits, which reference
// them by symbol. The positions are in a schema.
import { integer, pgEnum, pgSchema, pgView, text } from "drizzle-orm/pg-core";
import app from "../../../examples/hello/app.ts";

const tradeStatus = pgEnum("trade_status", ["Submitted", "Booked"]);

const positions = pgSchema("risk")
	.view("positions", {
		instrument_id: integer().primaryKey(),
		symbol: text().unique(),
	})
	.existing();

const trades = pgView("trades", {
	id: text().primaryKey(),
	instrument_id: integer().references(() => positions.instrument_id),
	status: tradeStatus(),
}).existing();

const limits = pgView("limits", {
	id: integer().primaryKey(),
	symbol: text().references(() => positions.symbol),
}).existing();

export default {
	name: "trades",
	api: {
		...app.api,
		queries: { positions, trades, limits },
		subscriptions: {},
	},
};
