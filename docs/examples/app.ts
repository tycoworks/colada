import { app } from "@tycoworks/colada";
import { alertAll } from "./functions.ts";
import { areas } from "./views.ts";

export default app({
	name: "rides",
	api: {
		queries: { areas },
		subscriptions: { areas },
		functions: { alertAll },
	},
});
