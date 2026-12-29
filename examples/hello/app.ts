// Serves the greetings in the database, and reads them in a mutation
import { app, mutation } from "@tycoworks/colada";
import { integer, pgView, text } from "drizzle-orm/pg-core";

// The database already has this view
const greetings = pgView("greetings", {
	id: integer().primaryKey(),
	message: text(),
}).existing();

const readGreetings = mutation({
	handler: async (ctx) => {
		const rows = await ctx.db.query(greetings);
		console.log(`Read ${rows.length} greetings`);
		return rows;
	},
});

export default app({
	database: {
		host: "materialize",
		port: 6875,
		user: "materialize",
		name: "materialize",
		passwordSecret: "materialize-login",
		maxQueries: 10,
		maxSubscriptions: 1000,
		connectionTimeoutMs: 10_000,
	},
	queries: { greetings },
	subscriptions: { greetings },
	port: 9080,
	mutations: { readGreetings },
});
