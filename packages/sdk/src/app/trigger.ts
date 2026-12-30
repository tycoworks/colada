import type { Changes } from "@tycoworks/colada-common";
import type { SQL } from "drizzle-orm";
import type { Context } from "./context.ts";
import type { Row, View } from "./view.ts";

/**
 * Code that runs when a view changes. A new trigger starts from now, so it doesn't run on the rows that are already
 * there.
 */
export interface Trigger<V extends View = View> {
	/** The view it follows */
	view: V;
	/**
	 * Which of the view's rows it follows, written as in Drizzle's own where. It follows them all without one. A row that
	 * starts to match comes as an insert, and one that stops matching comes as a delete.
	 */
	where?: SQL | undefined;
	// It's a method because TypeScript then lets one record hold triggers on different views
	/**
	 * Runs on all the changes made at one time, and finishes before the next ones. It can run more than once on the same
	 * changes, such as when it throws. What it returns goes nowhere.
	 */
	handler(ctx: Context, changes: Changes<Row<V>>): unknown;
	/**
	 * Runs on all the rows it follows as they are now, when the app fell too far behind and missed changes. The changes after
	 * that go to handler, which can get some that these rows already have.
	 */
	onResync(ctx: Context, rows: Row<V>[]): unknown;
}

/** Describes a trigger */
export function trigger<V extends View>(definition: Trigger<V>): Trigger<V> {
	return definition;
}
