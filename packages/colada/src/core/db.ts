// The app's database, as a mutation reads it
import type { View } from "./app.ts";

export interface Db {
	// All of a view's rows
	query<V extends View>(view: V): Promise<V["$inferSelect"][]>;
}
