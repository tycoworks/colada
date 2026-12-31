import { app, fn, trigger } from "@tycoworks/colada";
import { integer, pgView, text } from "drizzle-orm/pg-core";
import { alertDesk } from "./alerts.ts";

// Your streaming database already has these two views
const positions = pgView("positions", {
	symbol: text().primaryKey(),
	quantity: integer().notNull(),
}).existing();

const limitBreaches = pgView("limit_breaches", {
	symbol: text().primaryKey(),
	quantity: integer().notNull(),
	limit: integer().notNull(),
}).existing();

// Runs when a position goes over its limit
const breachAlerts = trigger({
	view: limitBreaches,
	handler: async (ctx, { inserts }) => {
		await Promise.all(inserts.map(alertDesk));
	},
	// Runs instead if the trigger missed some changes
	onResync: async (ctx, breaches) => {
		await Promise.all(breaches.map(alertDesk));
	},
});

// Runs when a client calls it
const resendAlerts = fn({
	handler: async (ctx) => {
		const breaches = await ctx.db.select().from(limitBreaches);
		await Promise.all(breaches.map(alertDesk));
	},
});

export default app({
	name: "positions",
	api: {
		queries: { positions },
		subscriptions: { positions },
		functions: { resendAlerts },
	},
	triggers: { breachAlerts },
});
