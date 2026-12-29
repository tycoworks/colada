import { connectTo, runService } from "@tycoworks/colada-common";
import { buildResolvers } from "./api/resolvers.ts";
import { generateSchema } from "./api/schema.ts";
import { serve } from "./api/server.ts";
import { loadSources } from "./config/sources.ts";
import { SETTINGS } from "./settings.ts";

await runService(SETTINGS, (settings) => {
	const connector = connectTo(settings.CONNECTOR_URL);
	const sources = loadSources(settings.SCHEMA_PATH);
	const schema = generateSchema(sources);
	const resolvers = buildResolvers(sources, connector);
	return serve(settings.PORT, schema, resolvers, connector, settings.UI);
});
