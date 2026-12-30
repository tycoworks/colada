import type { Row, View } from "./view.ts";

/** What an app's code can do with its database */
export interface Db {
	/** Gives all of a view's rows */
	query<V extends View>(view: V): Promise<Row<V>[]>;
}
