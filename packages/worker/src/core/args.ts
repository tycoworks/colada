// The check on a function's arguments, made from the columns that describe them
import type { Args, Values } from "@tycoworks/colada-sdk";
import { pgTable } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-orm/zod";
import { z } from "zod";

// JSON has no dates or bigints, so they come as text. Only ISO dates will do, since Node makes a date from almost any
// text.
const DATE = z
	.union(
		[z.iso.datetime({ offset: true }), z.iso.date()],
		"Invalid input: expected a date, such as 2026-12-30T14:30:00Z",
	)
	.transform((text) => new Date(text));
const BIGINT = z.string().regex(z.regexes.integer).transform(BigInt);

// Checks the JSON that a client sent, and gives the values it stands for. Sending nothing gives no arguments.
export function toSchema(args: Args): z.ZodType<Values<Args>> {
	const checks = Object.fromEntries(
		Object.keys(args).map((name) => [name, toCheck]),
	);
	return createInsertSchema(pgTable("args", args), checks)
		.strict()
		.prefault({});
}

// Drizzle's own check for a column, on the value that its JSON stands for. Drizzle lets a json column be null even with
// .notNull(), so that's refused here. A null that's allowed never gets this far.
function toCheck(schema: z.ZodType): z.ZodType {
	return fromJson(schema)
		.pipe(schema)
		.refine((value) => value !== null);
}

// Makes the values that JSON has no type for
function fromJson(schema: z.core.$ZodType): z.ZodType {
	if (schema instanceof z.ZodDate) {
		return DATE;
	}
	if (schema instanceof z.ZodBigInt) {
		return BIGINT;
	}
	if (schema instanceof z.ZodArray) {
		return z.array(fromJson(schema.element));
	}
	return z.any();
}
