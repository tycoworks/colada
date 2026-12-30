import { mutation } from "@tycoworks/colada";
import { alertDesk } from "./alerts.ts";
import { limitBreaches } from "./views.ts";

export const resendAlerts = mutation({
	handler: async (ctx) => {
		const breaches = await ctx.db.select().from(limitBreaches);
		for (const breach of breaches) {
			await alertDesk(breach);
		}
		return breaches.length;
	},
});
