// A database of a test's own, in the Materialize that DATABASE_HOST names
import { Client } from "pg";

const {
	DATABASE_HOST = "",
	DATABASE_PORT = "",
	DATABASE_USER = "",
	DATABASE_PASSWORD = "",
	DATABASE_NAME = "",
} = process.env;
export const options = {
	skip: DATABASE_HOST === "" && "DATABASE_HOST isn't set",
	// For a whole group of tests, on a machine much slower than a laptop
	timeout: 60_000,
};

export const login = {
	host: DATABASE_HOST,
	port: Number(DATABASE_PORT),
	user: DATABASE_USER,
	password: DATABASE_PASSWORD,
};

const TEST_DATABASE = `test_${String(process.pid)}`;

// Creates it, with the tables and views that the statements make
export async function createDatabase(statements: string[]) {
	await run(DATABASE_NAME, [`create database ${TEST_DATABASE}`]);
	await run(TEST_DATABASE, statements);
	return {
		name: TEST_DATABASE,
		// Runs a statement on it, and gives its rows
		run: (statement: string) => run(TEST_DATABASE, [statement]),
		keepChanges: (table: string) => keepChanges(TEST_DATABASE, table),
		drop: () => run(DATABASE_NAME, [`drop database ${TEST_DATABASE}`]),
	};
}

// Runs each statement in turn, and gives the last one's rows
async function run(database: string, statements: string[]) {
	const client = await connect(database);
	let rows: unknown[][] = [];
	for (const text of statements) {
		const result = await client.query<unknown[]>({ text, rowMode: "array" });
		rows = result.rows;
	}
	await client.end();
	return rows;
}

// Reads a table, and leaves the read open, so the database keeps every change after it. Gives the read's timestamp,
// and the function that ends it.
async function keepChanges(database: string, table: string) {
	const client = await connect(database);
	await client.query("begin");
	const { rows } = await client.query<{ timestamp: string }>(
		`select mz_now()::text as timestamp from ${table}`,
	);
	return {
		timestamp: BigInt(rows[0].timestamp),
		stop: () => client.end(),
	};
}

async function connect(database: string) {
	const client = new Client({ ...login, database });
	await client.connect();
	return client;
}
