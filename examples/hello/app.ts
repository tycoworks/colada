// A small example app
import { app } from "@tycoworks/colada";
import { integer, pgEnum, pgView, text } from "drizzle-orm/pg-core";

const Language = { English: "en", French: "fr" } as const;

const language = pgEnum("language", Language);

// The database already has this view
const greetings = pgView("greetings", {
	id: integer().primaryKey(),
	message: text(),
	language: language(),
}).existing();

export default app({
	name: "hello",
	api: {
		queries: { greetings },
		subscriptions: { greetings },
	},
});
