import { trigger } from "@tycoworks/colada";
import { alertDesk } from "./alerts.ts";
import { limitBreaches } from "./views.ts";

export const breachAlerts = trigger({
	view: limitBreaches,
	handler: async (ctx, { inserts }) => {
		for (const breach of inserts) {
			await alertDesk(breach);
		}
	},
	onResync: async (ctx, breaches) => {
		for (const breach of breaches) {
			await alertDesk(breach);
		}
	},
});
