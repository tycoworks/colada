import { createGatewayRuntime } from "@graphql-hive/gateway-runtime";
import { Logger } from "@graphql-hive/logger";
import { PinoLogWriter } from "@graphql-hive/logger/writers/pino";
import { createDefaultExecutor } from "@graphql-mesh/transport-common";
import { composeServices } from "@theguild/federation-composition";
import { log } from "@tycoworks/colada-service";
import { parse, printSchema, type GraphQLSchema } from "graphql";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";

// The app's views, as one of the APIs the gateway puts together, and as the way it calls that one
const VIEWS = "views";

// Serves the app's schema over HTTP on a port, and returns the function that stops it. Stopping ends the open
// requests.
export async function serve(
	port: number,
	schema: GraphQLSchema,
): Promise<() => void> {
	const gateway = createGatewayRuntime({
		logging: new Logger({ writers: [new PinoLogWriter(log)] }),
		supergraph: toSupergraph(schema),
		transportEntries: { [VIEWS]: { kind: VIEWS } },
		transports: {
			[VIEWS]: { getSubgraphExecutor: () => createDefaultExecutor(schema) },
		},
	});
	const server = createServer((request, response) => {
		void gateway(request, response);
	});
	server.listen(port);
	await once(server, "listening");
	return () => {
		server.close();
		server.closeAllConnections();
	};
}

// The gateway's runtime takes several APIs composed into one, even when there's only this one. It leaves out
// an API with no URL, though it never calls this one's.
function toSupergraph(schema: GraphQLSchema): string {
	const { errors = [], supergraphSdl } = composeServices([
		{ name: VIEWS, url: VIEWS, typeDefs: parse(printSchema(schema)) },
	]);
	assert(supergraphSdl !== undefined, errors.join("\n"));
	return supergraphSdl;
}
