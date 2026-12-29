// What an app's code can do with its database
import type { RowOf, View } from "./view.ts";

export interface Db {
	// All of a view's rows
	query<V extends View>(view: V): Promise<RowOf<V>[]>;
}
