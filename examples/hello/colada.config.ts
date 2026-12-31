// How the app connects to Materialize and Restate
import { config, materialize, restate } from "@tycoworks/colada";

export default config({
	database: materialize({
		host: "materialize",
		port: 6875,
		user: "materialize",
		name: "materialize",
		passwordSecret: "materialize-login",
		maxQueries: 10,
		maxSubscriptions: 1000,
		connectionTimeoutMs: 10_000,
	}),
	engine: restate({
		port: 9080,
		retentionDays: 30,
		handlerTimeoutMs: 600_000,
	}),
	gateway: { port: 4000, ui: true },
});
