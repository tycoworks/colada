// A trigger: code that runs when a view changes
import type { Changes } from "@tycoworks/colada-common";
import type { Context } from "./context.ts";
import type { Row, View } from "./view.ts";

export interface Trigger<V extends View = View> {
	view: V;
	// Runs on all the changes made at one time, and finishes before the next ones. What it returns goes nowhere.
	// It's a method because TypeScript then lets one record hold triggers on different views.
	handler(ctx: Context, changes: Changes<Row<V>>): unknown;
	// Runs on all the view's rows as they are now, when changes were missed because the app fell further behind than the
	// database remembers. The changes after that go to handler as usual.
	onResync(ctx: Context, rows: Row<V>[]): unknown;
}

export function trigger<V extends View>(definition: Trigger<V>): Trigger<V> {
	return definition;
}
