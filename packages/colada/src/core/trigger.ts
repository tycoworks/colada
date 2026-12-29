// A trigger: a function that the worker runs on Restate when a view changes
import type { Changes } from "@tycoworks/colada-common";
import type { View } from "./app.ts";
import type { Context } from "./context.ts";
import { keyOf } from "./view.ts";

export interface Trigger<V extends View = View> {
	view: V;
	// Runs on all the changes made at one time, and finishes before the next ones. What it returns goes nowhere.
	// It's a method because TypeScript then lets one record hold triggers on different views.
	handler(ctx: Context, changes: Changes<V["$inferSelect"]>): unknown;
}

// Throws if the view has no key, which the worker needs to follow it
export function trigger<V extends View>(definition: Trigger<V>): Trigger<V> {
	keyOf(definition.view);
	return definition;
}
