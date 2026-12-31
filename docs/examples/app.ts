import { app } from "@tycoworks/colada";
import { resendAlerts } from "./functions.ts";
import { breachAlerts } from "./triggers.ts";
import { positions } from "./views.ts";

export default app({
	name: "positions",
	api: {
		queries: { positions },
		subscriptions: { positions },
		functions: { resendAlerts },
	},
	triggers: { breachAlerts },
});
