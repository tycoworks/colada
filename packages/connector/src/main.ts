import { env, envInteger, runService } from "@tycoworks/colada-common";
import { serve } from "./api/server.ts";
import { materialize } from "./database/materialize.ts";

await runService("CONNECTOR_PORT", (port) => {
	const database = materialize({
		host: env("DATABASE_HOST"),
		port: envInteger("DATABASE_PORT"),
		user: env("DATABASE_USER"),
		password: env("DATABASE_PASSWORD"),
		name: env("DATABASE_NAME"),
		maxQueries: envInteger("DATABASE_MAX_QUERIES"),
		maxSubscriptions: envInteger("DATABASE_MAX_SUBSCRIPTIONS"),
		connectionTimeoutMs: envInteger("DATABASE_CONNECTION_TIMEOUT_MS"),
	});
	return serve(port, database);
});
