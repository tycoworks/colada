import { app } from "@tycoworks/colada";
import { resendAlerts } from "./mutations.ts";
import { breachAlerts } from "./triggers.ts";
import { positions } from "./views.ts";

export default app({
	name: "positions",
	api: {
		queries: { positions },
		subscriptions: { positions },
		mutations: { resendAlerts },
	},
	triggers: { breachAlerts },
});
