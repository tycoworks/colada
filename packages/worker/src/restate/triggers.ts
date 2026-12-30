// Runs the app's triggers when Restate calls the worker
import * as restate from "@restatedev/restate-sdk";
import type { Changes, Db, RowOf, Trigger, View } from "@tycoworks/colada";
import type { Batch } from "@tycoworks/colada-common";
import type { CountRun } from "../metrics.ts";

// The name Restate keeps the time of a trigger's last batch under
const LAST_TIME = "lastTime";

// The batch that each trigger is on. Its rows stay in memory, and Restate only hears about its time.
export type CurrentBatches = Map<string, Batch<RowOf<View>>>;

// They're one Restate object, which has a key for each trigger, and runs a key's batches one at a time
export function defineTriggers(
	name: string,
	triggers: Record<string, Trigger>,
	db: Db,
	countRun: CountRun,
	currentBatches: CurrentBatches,
) {
	async function runCode(
		trigger: string,
		changes: Changes<RowOf<View>>,
	): Promise<void> {
		await countRun(trigger, async () => {
			await triggers[trigger].handler({ db }, changes);
		});
	}
	// Runs the trigger on its current batch, and returns whether it's finished the one from that time
	async function runBatch(
		ctx: restate.ObjectContext,
		time: string,
	): Promise<boolean> {
		if (await isFinished(ctx, time)) {
			return true;
		}
		const batch = currentBatches.get(ctx.key);
		if (batch?.timestamp !== BigInt(time)) {
			return false;
		}
		await runCode(ctx.key, batch.changes);
		saveFinished(ctx, time);
		return true;
	}
	return restate.implement(describeTriggers(name), { handlers: { runBatch } });
}

async function isFinished(
	ctx: restate.ObjectContext,
	time: string,
): Promise<boolean> {
	const lastTime = await ctx.get<string>(LAST_TIME);
	return lastTime !== null && BigInt(time) <= BigInt(lastTime);
}

function saveFinished(ctx: restate.ObjectContext, time: string): void {
	ctx.set(LAST_TIME, time);
}

// Times are written as text, since JSON can't hold a bigint
export function describeTriggers(app: string) {
	return restate.iface.object(`${app}-triggers`, {
		runBatch: restate.iface.json<string, boolean>(),
	});
}
