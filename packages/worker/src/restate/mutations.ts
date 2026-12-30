// Runs the app's mutations when Restate calls the worker, which it does each time a client calls one
import * as restate from "@restatedev/restate-sdk";
import type { Db, Mutation } from "@tycoworks/colada";
import type { CountRun } from "../metrics.ts";

// They're one Restate service, which runs its calls side by side. It's named after the app, so a client calls each at
// /<app>/<mutation>.
export function defineMutations(
	name: string,
	mutations: Record<string, Mutation>,
	db: Db,
	countRun: CountRun,
) {
	const handlers = Object.fromEntries(
		Object.entries(mutations).map(([key, mutation]) => [
			key,
			() => countRun(key, () => Promise.resolve(mutation.handler({ db }))),
		]),
	);
	return restate.service({ name, handlers });
}
