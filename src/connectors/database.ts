// The handlers write the primary's tables, in Postgres, and read the views in the replica, Materialize.
import { drizzle } from "drizzle-orm/node-postgres";
import { withReplicas } from "drizzle-orm/pg-core";
import pg from "pg";

const primaryPool = new pg.Pool({
	host: process.env.CONNECTION_POSTGRES_HOST,
	port: Number(process.env.CONNECTION_POSTGRES_PORT),
	user: process.env.CONNECTION_POSTGRES_USERNAME,
	password: process.env.CONNECTION_POSTGRES_LOGIN_PASSWORD,
	database: process.env.CONNECTION_POSTGRES_DATABASE,
});
// Each read waits until Materialize has every change Postgres had when it was sent, so a read straight
// after a write sees it
const replicaPool = new pg.Pool({
	host: process.env.CONNECTION_MATERIALIZE_HOST,
	port: Number(process.env.CONNECTION_MATERIALIZE_PORT),
	user: process.env.CONNECTION_MATERIALIZE_USERNAME,
	database: process.env.CONNECTION_MATERIALIZE_DATABASE,
	options: "-c real_time_recency=true",
});
// A connection that drops while idle is replaced on the next statement
for (const pool of [primaryPool, replicaPool]) {
	pool.on("error", (error: Error) => {
		console.warn(`database connection lost: ${error.message}`);
	});
}

// Writes and reads go to the primary. A read of the replica's views goes to db.$replica.
export const db = withReplicas(drizzle({ client: primaryPool }), [
	drizzle({ client: replicaPool }),
]);
