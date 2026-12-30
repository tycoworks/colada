// Runs one of the app's mutations, by calling its code with what it can use
import type { Db, Mutation } from "@tycoworks/colada";

export async function mutation(definition: Mutation, db: Db): Promise<unknown> {
	return await definition.handler({ db });
}
