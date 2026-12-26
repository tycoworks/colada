import { env, envInteger, log } from "@tycoworks/colada-service";
import { buildResolvers } from "./api/resolvers.ts";
import { generateSchema } from "./api/schema.ts";
import { serve } from "./api/server.ts";
import { loadSources } from "./config/sources.ts";
import { connectTo } from "./connector.ts";

const port = envInteger("GATEWAY_PORT");
const connector = connectTo(env("CONNECTOR_URL"));
const sources = loadSources(env("SCHEMA_PATH"));
const schema = generateSchema(sources);
const stop = await serve(port, schema, buildResolvers(sources, connector));
log.info({ port }, "Listening");

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
process.on("SIGTERM", () => {
	log.info("Stopping");
	stop();
});
