import { app, fn } from "@tycoworks/colada";
import { eq } from "drizzle-orm";
import { integer, pgView, text } from "drizzle-orm/pg-core";
import { alertDrivers } from "./drivers.ts";

// The riders waiting and the free drivers in each area
const areas = pgView("areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();

// Runs when staff press an area's button
const alertArea = fn({
	args: { name: text().notNull() },
	handler: async (ctx, { name }) => {
		const found = await ctx.db
			.select()
			.from(areas)
			.where(eq(areas.name, name));
		await Promise.all(found.map(alertDrivers));
		return { alerted: found.length > 0 };
	},
});

export default app({
	name: "rides",
	api: {
		queries: { areas },
		subscriptions: { areas },
		functions: { alertArea },
	},
});
