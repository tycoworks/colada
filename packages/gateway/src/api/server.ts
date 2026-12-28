import {
	createGatewayRuntime,
	type GatewayPlugin,
} from "@graphql-hive/gateway-runtime";
import { Logger } from "@graphql-hive/logger";
import { PinoLogWriter } from "@graphql-hive/logger/writers/pino";
import { useOpenTelemetry } from "@graphql-hive/plugin-opentelemetry";
import { createDefaultExecutor } from "@graphql-mesh/transport-common";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { isAsyncIterable, type IResolvers } from "@graphql-tools/utils";
import { context } from "@opentelemetry/api";
import { composeServices } from "@theguild/federation-composition";
import { log, within } from "@tycoworks/colada-common";
import { parse } from "graphql";
import { useReadinessCheck } from "graphql-yoga";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Connector } from "../database/connector.ts";
import { checkVariables } from "./validation.ts";

// The app's views, as one of the APIs the gateway puts together, and as the way it calls that one
const VIEWS = "views";

// Where Kubernetes asks whether the gateway is ready, and whether it's alive
const READY = "/ready";
const ALIVE = "/healthcheck";

// Serves the app's schema over HTTP on a port, and returns the function that stops it. Stopping ends the open
// requests.
export async function serve(
	port: number,
	schema: string,
	resolvers: IResolvers,
	connector: Connector,
): Promise<() => void> {
	const readiness = useReadinessCheck({
		endpoint: READY,
		check: ({ request }) => connector.isReady(request.signal),
	});
	const views = makeExecutableSchema({ typeDefs: schema, resolvers });
	const gateway = createGatewayRuntime({
		logging: new Logger({ writers: [new PinoLogWriter(log)] }),
		healthCheckEndpoint: ALIVE,
		plugins: (config) => [
			useOpenTelemetry({
				...config,
				traces: { spans: { http: isTraced } },
				// Its hash of a query throws for a list in JSON, or where one value goes, and the query then fails
				hashOperation: null,
			}),
			keepTrace,
			checkVariables,
			readiness,
		],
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

// Whether a request is a client's. Nobody follows a health check, and Kubernetes makes them all the time.
function isTraced({ request }: { request: Request }): boolean {
	return ![READY, ALIVE].includes(new URL(request.url).pathname);
}

// Keeps a subscription in its request's trace, which Hive's plugin only does for the start of its response
const keepTrace: GatewayPlugin = {
	onResultProcess(answer) {
		if (isAsyncIterable(answer.result)) {
			answer.setResult(within(context.active(), answer.result));
		}
	},
};

// The gateway's runtime takes several APIs composed into one, even when there's only this one. It leaves out
// an API with no URL, though it never calls this one's.
function toSupergraph(schema: string): string {
	const { errors = [], supergraphSdl } = composeServices([
		{ name: VIEWS, url: VIEWS, typeDefs: parse(schema) },
	]);
	assert(supergraphSdl !== undefined, errors.join("\n"));
	return supergraphSdl;
}
