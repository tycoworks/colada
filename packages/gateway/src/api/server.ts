import { createGatewayRuntime } from "@graphql-hive/gateway-runtime";
import { Logger } from "@graphql-hive/logger";
import { PinoLogWriter } from "@graphql-hive/logger/writers/pino";
import { createDefaultExecutor } from "@graphql-mesh/transport-common";
import { makeExecutableSchema } from "@graphql-tools/schema";
import type { IResolvers } from "@graphql-tools/utils";
import { composeServices } from "@theguild/federation-composition";
import { log } from "@tycoworks/colada-common";
import { parse } from "graphql";
import { useReadinessCheck } from "graphql-yoga";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Connector } from "../database/connector.ts";
import { checkVariables } from "./validation.ts";

// The app's views, as one of the APIs the gateway puts together, and as the way it calls that one
const VIEWS = "views";

// Serves the app's schema over HTTP on a port, and returns the function that stops it. Stopping ends the open
// requests.
export async function serve(
	port: number,
	schema: string,
	resolvers: IResolvers,
	connector: Connector,
): Promise<() => void> {
	const readiness = useReadinessCheck({
		endpoint: "/ready",
		check: ({ request }) => connector.isReady(request.signal),
	});
	const views = makeExecutableSchema({ typeDefs: schema, resolvers });
	const gateway = createGatewayRuntime({
		logging: new Logger({ writers: [new PinoLogWriter(log)] }),
		plugins: () => [checkVariables, readiness],
		supergraph: toSupergraph(schema),
		transportEntries: { [VIEWS]: { kind: VIEWS } },
		transports: {
			[VIEWS]: { getSubgraphExecutor: () => createDefaultExecutor(views) },
		},
	});
	// Otherwise it loads the schema on the first request
	await gateway.getSchema();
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
function toSupergraph(schema: string): string {
	const { errors = [], supergraphSdl } = composeServices([
		{ name: VIEWS, url: VIEWS, typeDefs: parse(schema) },
	]);
	assert(supergraphSdl !== undefined, errors.join("\n"));
	return supergraphSdl;
}
