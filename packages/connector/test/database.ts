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
		drop: () => run(DATABASE_NAME, [`drop database ${TEST_DATABASE}`]),
	};
}

// Runs each statement in turn, and gives the last one's rows
async function run(database: string, statements: string[]) {
	const client = new Client({ ...login, database });
	await client.connect();
	let rows: unknown[][] = [];
	for (const text of statements) {
		const result = await client.query<unknown[]>({ text, rowMode: "array" });
		rows = result.rows;
	}
	await client.end();
	return rows;
}
