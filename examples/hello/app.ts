// Says hello when a client calls it, and serves the greetings in the database
import { app, mutation } from "@tycoworks/colada";
import { greetings } from "./views.ts";

export default app({
	port: 9080,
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
	mutations: {
		hello: mutation({ handler: () => "hello world" }),
	},
});
