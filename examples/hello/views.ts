// The views the app reads, which the database already has
import { integer, pgView, text } from "drizzle-orm/pg-core";

export const greetings = pgView("greetings", {
	id: integer().primaryKey(),
	message: text(),
}).existing();
