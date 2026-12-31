// A small example app
import { app, fn } from "@tycoworks/colada";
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

const readGreetings = fn({
	args: { language: language().notNull() },
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.select()
			.from(greetings)
			.where(eq(greetings.language, args.language));
		console.log(`Read ${rows.length} greetings`);
		return rows;
	},
});

export default app({
	name: "hello",
	api: {
		queries: { greetings },
		subscriptions: { greetings },
		functions: { readGreetings },
	},
});
