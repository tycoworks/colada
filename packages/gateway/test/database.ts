// Runs a gateway and a connector on tables of a test's own in Materialize
import getPort from "get-port";
import { createDatabase, login } from "../../connector/test/database.ts";
import { readMetrics, startGateway, startService } from "./gateway.ts";

export { options } from "../../connector/test/database.ts";

export async function startOnTables(tables: string[], schema: string) {
	const database = await createDatabase(tables);
	const port = String(await getPort());
	const metricsPort = await getPort();
	const gateway = await startGateway(schema, `http://localhost:${port}`);
	const settings = {
		CONNECTOR_PORT: port,
		METRICS_PORT: String(metricsPort),
		DATABASE_HOST: login.host,
		DATABASE_PORT: String(login.port),
		DATABASE_USER: login.user,
		DATABASE_PASSWORD: login.password,
		DATABASE_NAME: database.name,
		DATABASE_MAX_QUERIES: "4",
		DATABASE_MAX_SUBSCRIPTIONS: "4",
		DATABASE_CONNECTION_TIMEOUT_MS: "5000",
	};
	const connector = await startService(
		"../connector/src/main.ts",
		settings,
		gateway.isReady,
	);
	return {
		...gateway,
		change: database.run,
		connectorMetrics: () => readMetrics(metricsPort),
		stop: async () => {
			await gateway.stop();
			await connector.stop();
			await database.drop();
		},
	};
}
