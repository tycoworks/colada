import { integer, pgView, text } from "drizzle-orm/pg-core";

export const areas = pgView("areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();

export const busyAreas = pgView("busy_areas", {
	name: text().primaryKey(),
	riders: integer().notNull(),
	drivers: integer().notNull(),
}).existing();
