// Runs a gateway and a connector on tables of a test's own, in the Materialize that DATABASE_HOST names
import getPort from "get-port";
import { Client } from "pg";
import { startGateway, startService } from "./gateway.ts";

const {
	DATABASE_HOST = "",
	DATABASE_PORT = "",
	DATABASE_USER = "",
	DATABASE_PASSWORD = "",
	DATABASE_NAME = "",
} = process.env;
export const options = {
	skip: DATABASE_HOST === "" && "DATABASE_HOST isn't set",
	timeout: 20_000,
};

// The tables go in a database of their own, which goes when the gateway stops
const TEST_DATABASE = `gateway_test_${String(process.pid)}`;

export async function startOnTables(tables: string[], schema: string) {
	await run(DATABASE_NAME, [`create database ${TEST_DATABASE}`]);
	await run(TEST_DATABASE, tables);
	const port = String(await getPort());
	const gateway = await startGateway(schema, `http://localhost:${port}`);
	const connector = await startService("../connector/src/main.ts", {
		CONNECTOR_PORT: port,
		SCHEMA_PATH: gateway.schemaPath,
		DATABASE_HOST,
		DATABASE_PORT,
		DATABASE_USER,
		DATABASE_PASSWORD,
		DATABASE_NAME: TEST_DATABASE,
		DATABASE_MAX_QUERIES: "4",
		DATABASE_MAX_SUBSCRIPTIONS: "4",
		DATABASE_CONNECTION_TIMEOUT_MS: "5000",
	});
	return {
		...gateway,
		change: (statement: string) => run(TEST_DATABASE, [statement]),
		stop: async () => {
			await gateway.stop();
			await connector.stop();
			await run(DATABASE_NAME, [`drop database ${TEST_DATABASE}`]);
		},
	};
}

// Runs SQL on a database, apart from the gateway
async function run(database: string, statements: string[]) {
	const client = new Client({
		host: DATABASE_HOST,
		port: Number(DATABASE_PORT),
		user: DATABASE_USER,
		password: DATABASE_PASSWORD,
		database,
	});
	await client.connect();
	for (const statement of statements) {
		await client.query(statement);
	}
	await client.end();
}
