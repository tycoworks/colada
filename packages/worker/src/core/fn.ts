// Runs one of the app's functions, by calling its code with what it can use, and the arguments it was sent
import type { Args, Db, Fn, Values } from "@tycoworks/colada-sdk";

export async function fn(
	definition: Fn,
	db: Db,
	args: Values<Args>,
): Promise<unknown> {
	return await definition.handler({ db }, args);
}
