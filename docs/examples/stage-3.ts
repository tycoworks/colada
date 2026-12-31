import { app, fn, trigger } from "@tycoworks/colada";
import { integer, pgView, text } from "drizzle-orm/pg-core";
import { alertDrivers } from "./drivers.ts";

// The riders waiting and the free drivers in each area
const areas = pgView("areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();

// The areas with more riders than drivers
const busyAreas = pgView("busy_areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();

// Runs when staff press the button
const alertAll = fn({
	handler: async (ctx) => {
		const busy = await ctx.db.select().from(busyAreas);
		await Promise.all(busy.map(alertDrivers));
		return busy.length;
	},
});

// Runs when an area gets busy
const alertWhenBusy = trigger({
	view: busyAreas,
	handler: async (ctx, { inserts }) => {
		await Promise.all(inserts.map(alertDrivers));
	},
	// Runs instead if the trigger missed some changes
	onResync: async (ctx, busy) => {
		await Promise.all(busy.map(alertDrivers));
	},
});

export default app({
	name: "rides",
	api: {
		queries: { areas },
		subscriptions: { areas },
		functions: { alertAll },
	},
	triggers: { alertWhenBusy },
});
