import {
	env,
	envInteger,
	log,
	readSchema,
	readViews,
	stopOnSigterm,
} from "@tycoworks/colada-common";
import { serve } from "./api/server.ts";
import { materialize } from "./database/materialize.ts";

const port = envInteger("CONNECTOR_PORT");
const views = readViews(readSchema(env("SCHEMA_PATH")));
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
const stop = await serve(port, views, database);
log.info({ port, views: [...views.keys()] }, "Listening");
stopOnSigterm(stop);
