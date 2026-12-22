// The handlers write the record, the tables in Postgres, and read the views in Materialize.
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

const recordPool = new pg.Pool({
	host: process.env.CONNECTION_POSTGRES_HOST,
	port: Number(process.env.CONNECTION_POSTGRES_PORT),
	user: process.env.CONNECTION_POSTGRES_USERNAME,
	password: process.env.CONNECTION_POSTGRES_LOGIN_PASSWORD,
	database: process.env.CONNECTION_POSTGRES_DATABASE,
});
// Each read waits until Materialize has every change Postgres had when it was sent, so a read straight
// after a write sees it
const viewsPool = new pg.Pool({
	host: process.env.CONNECTION_MATERIALIZE_HOST,
	port: Number(process.env.CONNECTION_MATERIALIZE_PORT),
	user: process.env.CONNECTION_MATERIALIZE_USERNAME,
	database: process.env.CONNECTION_MATERIALIZE_DATABASE,
	options: "-c real_time_recency=true",
});
// A connection that drops while idle is replaced on the next statement
for (const pool of [recordPool, viewsPool]) {
	pool.on("error", (error: Error) => {
		console.warn(`database connection lost: ${error.message}`);
	});
}

// A binding's column, such as instrumentId, is the database's instrument_id
export const record = drizzle(recordPool, { casing: "snake_case" });
export const views = drizzle(viewsPool, { casing: "snake_case" });
