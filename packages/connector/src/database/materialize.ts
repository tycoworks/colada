// Reads Materialize, over Postgres's protocol
import { log } from "@tycoworks/colada-service";
import pg from "pg";
import { dummy } from "./dummy.ts";
import {
	DatabaseUnavailableError,
	InvalidStatementError,
	type Database,
	type Result,
	type Row,
	type Statement,
} from "./types.ts";
import { parserOf, typeNameOf } from "./values.ts";

export interface DatabaseSettings {
	host: string;
	port: number;
	user: string;
	// Empty for a database that doesn't ask for one
	password: string;
	name: string;
	// The most connections open at once
	maxConnections: number;
	// How long a call waits for a connection, whether a new one or a free one
	connectionTimeoutMs: number;
}

// How node-postgres runs a caller's statement
const STATEMENT_OPTIONS = {
	// Gives each row as a list of values, in the order the SQL selects them
	rowMode: "array",
	// Refuses more than one statement
	queryMode: "extended",
} as const;

export function materialize({
	host,
	port,
	user,
	password,
	name,
	maxConnections,
	connectionTimeoutMs,
}: DatabaseSettings): Database {
	const pool = new pg.Pool({
		host,
		port,
		user,
		password,
		database: name,
		max: maxConnections,
		connectionTimeoutMillis: connectionTimeoutMs,
		types: { getTypeParser: parserOf },
		// Idle connections don't hold the process open once the server has stopped
		allowExitOnIdle: true,
	});
	// A connection that fails while idle leaves the pool. One in use also fails its statement, which is
	// where that error is handled.
	pool.on("error", (error) => {
		log.warn({ err: error }, "Lost an idle connection");
	});
	pool.on("connect", (connection) => connection.on("error", () => undefined));

	return {
		// Subscriptions are fake until SUBSCRIBE is built
		...dummy,

		async query(statement, signal) {
			const connection = await connect(pool);
			// Closing the connection fails its statement, so the caller isn't kept waiting. Materialize
			// may still run the statement to its end.
			const cancel = () => void connection.end();
			signal.addEventListener("abort", cancel);
			try {
				signal.throwIfAborted();
				const result = await read(connection, statement);
				connection.release();
				return result;
			} catch (error) {
				// Its transaction may still be open, so the connection isn't used again
				connection.release(true);
				// The database sent the error, or the connection did
				throw error instanceof pg.DatabaseError
					? new InvalidStatementError(error.message)
					: new DatabaseUnavailableError({ cause: error });
			} finally {
				signal.removeEventListener("abort", cancel);
			}
		},
	};
}

async function connect(pool: pg.Pool): Promise<pg.PoolClient> {
	try {
		return await pool.connect();
	} catch (error) {
		throw new DatabaseUnavailableError({ cause: error });
	}
}

// Runs a statement in a transaction that refuses to write
async function read(
	connection: pg.ClientBase,
	{ sql, params }: Statement,
): Promise<Result> {
	await connection.query("BEGIN READ ONLY");
	const { fields, rows } = await connection.query<Row>({
		...STATEMENT_OPTIONS,
		text: sql,
		values: params,
	});
	await connection.query("COMMIT");
	const columns = fields.map(({ name, dataTypeID }) => ({
		name,
		type: typeNameOf(dataTypeID),
	}));
	return { columns, rows };
}
