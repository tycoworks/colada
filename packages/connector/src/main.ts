import { env, envInteger, log } from "@tycoworks/colada-service";
import { serve } from "./api/server.ts";
import { materialize } from "./database/materialize.ts";

const port = envInteger("CONNECTOR_PORT");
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
const stop = await serve(port, database);
log.info({ port }, "Listening");

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
process.on("SIGTERM", () => {
	log.info("Stopping");
	stop();
});
