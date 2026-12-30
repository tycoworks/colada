// Runs one of the app's functions, by calling its code with what it can use
import type { Db, Fn } from "@tycoworks/colada-sdk";

export async function fn(definition: Fn, db: Db): Promise<unknown> {
	return await definition.handler({ db });
}
