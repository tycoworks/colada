import type { InferModelFromColumns } from "drizzle-orm";
import type { AnyPgColumnBuilder, PgBuildColumns } from "drizzle-orm/pg-core";
import type { Context } from "./context.ts";

/** What a function takes, each argument written as one of Drizzle's own columns */
export type Args = Record<
	string,
	// A default would never be used, so a column can't have one
	AnyPgColumnBuilder & { _: { hasDefault?: false } }
>;

/** The values of a function's arguments */
export type Values<A extends Args> = InferModelFromColumns<
	PgBuildColumns<string, A>,
	"insert"
>;

/** Code that runs each time it's called */
export interface Fn<A extends Args = Args> {
	/**
	 * The arguments it takes, each under its name. One can be null or left out, unless its column has .notNull(). A client
	 * sends a date or a bigint as text, and a call whose arguments don't fit is refused.
	 */
	args?: A | undefined;
	/** Only the app itself can run a function that has this. Clients can call every other one. */
	private?: true | undefined;
	// It's a method because TypeScript then lets one record hold functions with different arguments
	/** Runs on each call, and again from the top if it throws. What it returns goes back to the client as JSON. */
	handler(ctx: Context, args: Values<A>): unknown;
}

/** Describes a function */
export function fn<A extends Args>(definition: Fn<A>): Fn<A> {
	return definition;
}
