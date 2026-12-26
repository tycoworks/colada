import { env, envInteger, log } from "@tycoworks/colada-service";
import { buildSchema } from "./api/schema.ts";
import { serve } from "./api/server.ts";
import { loadSources } from "./config/sources.ts";
import { connectTo } from "./connector.ts";

const port = envInteger("GATEWAY_PORT");
const connector = connectTo(env("CONNECTOR_URL"));
const sources = loadSources(env("SCHEMA_PATH"));
const stop = await serve(port, buildSchema(sources, connector));
log.info({ port }, "Listening");

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
process.on("SIGTERM", () => {
	log.info("Stopping");
	stop();
});
