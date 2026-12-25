import { serve } from "./api/server.ts";
import { materialize } from "./database/materialize.ts";
import { env, envInteger } from "./env.ts";

const port = envInteger("CONNECTOR_PORT");
const database = materialize({
	host: env("DATABASE_HOST"),
	port: envInteger("DATABASE_PORT"),
	user: env("DATABASE_USER"),
	password: env("DATABASE_PASSWORD"),
	name: env("DATABASE_NAME"),
	maxConnections: envInteger("DATABASE_MAX_CONNECTIONS"),
	connectionTimeoutMs: envInteger("DATABASE_CONNECTION_TIMEOUT_MS"),
});
const stop = await serve(port, database);
console.log(`Listening on ${String(port)}`);

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
process.on("SIGTERM", stop);
