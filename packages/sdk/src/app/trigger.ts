import type { Changes } from "@tycoworks/colada-common";
import type { Context } from "./context.ts";
import type { Row, View } from "./view.ts";

/**
 * Code that runs when a view changes. A new trigger starts from now, so it doesn't run on the rows that are already
 * there.
 */
export interface Trigger<V extends View = View> {
	/** The view it follows */
	view: V;
	// It's a method because TypeScript then lets one record hold triggers on different views
	/**
	 * Runs on all the changes made at one time, and finishes before the next ones. It can run more than once on the same
	 * changes, such as when it throws. What it returns goes nowhere.
	 */
	handler(ctx: Context, changes: Changes<Row<V>>): unknown;
	/**
	 * Runs on all the view's rows as they are now, when the app fell too far behind and missed changes. The changes after
	 * that go to handler, which can get some that these rows already have.
	 */
	onResync(ctx: Context, rows: Row<V>[]): unknown;
}

/** Describes a trigger */
export function trigger<V extends View>(definition: Trigger<V>): Trigger<V> {
	return definition;
}
