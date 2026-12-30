// A small example app
import { app, mutation, trigger } from "@tycoworks/colada";
import { eq } from "drizzle-orm";
import { integer, pgEnum, pgView, text } from "drizzle-orm/pg-core";

const Language = { English: "en", French: "fr" } as const;

const language = pgEnum("language", Language);

// The database already has this view
const greetings = pgView("greetings", {
	id: integer().primaryKey(),
	message: text(),
	language: language(),
}).existing();

const readGreetings = mutation({
	handler: async (ctx) => {
		const rows = await ctx.db.select().from(greetings);
		console.log(`Read ${rows.length} greetings`);
		return rows;
	},
});

const logGreetings = trigger({
	view: greetings,
	where: eq(greetings.language, Language.English),
	handler: (ctx, { inserts, updates, deletes }) => {
		console.log(
			`${inserts.length} greetings came, ${updates.length} changed, and ${deletes.length} left`,
		);
	},
	onResync: (ctx, rows) => {
		console.log(
			`Missed some changes, and there are ${rows.length} greetings now`,
		);
	},
});

export default app({
	name: "hello",
	api: {
		queries: { greetings },
		subscriptions: { greetings },
		mutations: { readGreetings },
	},
	triggers: { logGreetings },
});
