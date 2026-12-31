import { fn } from "@tycoworks/colada";
import { alertDrivers } from "./drivers.ts";
import { busyAreas } from "./views.ts";

export const alertAll = fn({
	handler: async (ctx) => {
		const busy = await ctx.db.select().from(busyAreas);
		await Promise.all(busy.map(alertDrivers));
		return busy.length;
	},
});
