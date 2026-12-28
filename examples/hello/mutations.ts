// The mutations clients can call
import { mutation } from "@tycoworks/colada";
import { greetings } from "./views.ts";

export const readGreetings = mutation({
	handler: async (ctx) => {
		const rows = await ctx.db.query(greetings);
		ctx.log.info(`Read ${rows.length} greetings`);
		return rows;
	},
});
