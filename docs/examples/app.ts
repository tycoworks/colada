import { app } from "@tycoworks/colada";
import { integer, pgView, text } from "drizzle-orm/pg-core";

// The riders waiting and the free drivers in each area
const areas = pgView("areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();

export default app({
	name: "rides",
	api: {
		queries: { areas },
		subscriptions: { areas },
	},
});
