// A SELECT on a database that speaks Postgres's protocol, which says which database it was if it fails
import pg from "pg";

export async function select<Row>(
	label: string,
	url: string,
	sql: string,
): Promise<Row[]> {
	const client = new pg.Client({ connectionString: url });
	try {
		await client.connect();
		return (await client.query(sql)).rows as Row[];
	} catch (error) {
		throw new Error(
			`Couldn't read ${label}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	} finally {
		await client.end().catch(() => undefined);
	}
}
