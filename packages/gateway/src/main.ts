import { env, envInteger, log, stopOnSigterm } from "@tycoworks/colada-common";
import { buildResolvers } from "./api/resolvers.ts";
import { generateSchema } from "./api/schema.ts";
import { serve } from "./api/server.ts";
import { loadSources } from "./config/sources.ts";
import { connectTo } from "./database/connector.ts";

const port = envInteger("GATEWAY_PORT");
const connector = connectTo(env("CONNECTOR_URL"));
const sources = loadSources(env("SCHEMA_PATH"));
const schema = generateSchema(sources);
const resolvers = buildResolvers(sources, connector);
const stop = await serve(port, schema, resolvers, connector);
log.info({ port }, "Listening");
stopOnSigterm(stop);
