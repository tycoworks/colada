import { trigger } from "@tycoworks/colada";
import { alertDrivers } from "./drivers.ts";
import { busyAreas } from "./views.ts";

export const alertWhenBusy = trigger({
	view: busyAreas,
	handler: async (ctx, { inserts }) => {
		await Promise.all(inserts.map(alertDrivers));
	},
	onResync: async (ctx, busy) => {
		await Promise.all(busy.map(alertDrivers));
	},
});
