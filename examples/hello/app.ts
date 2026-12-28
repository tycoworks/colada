// Serves the greetings in the database
import { app } from "@tycoworks/colada";
import { readGreetings } from "./mutations.ts";
import { greetings } from "./views.ts";

export default app({
	database: {
		host: "materialize",
		port: 6875,
		user: "materialize",
		name: "materialize",
		passwordSecret: "materialize-login",
		maxQueries: 10,
		maxSubscriptions: 1000,
		connectionTimeoutMs: 10_000,
	},
	queries: { greetings },
	subscriptions: { greetings },
	port: 9080,
	mutations: { readGreetings },
});
