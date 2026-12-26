// Says hello when a client calls it
import { app, mutation } from "@tycoworks/colada";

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
	mutations: {
		hello: mutation({ handler: () => "hello world" }),
	},
});
