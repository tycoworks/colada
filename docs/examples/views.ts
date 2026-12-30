import { integer, pgView, text } from "drizzle-orm/pg-core";

export const positions = pgView("positions", {
	symbol: text().primaryKey(),
	quantity: integer().notNull(),
}).existing();

export const limitBreaches = pgView("limit_breaches", {
	symbol: text().primaryKey(),
	quantity: integer().notNull(),
	limit: integer().notNull(),
}).existing();
