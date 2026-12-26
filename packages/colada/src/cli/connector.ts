// The connector, which reads the app's database: its place in the chart
import type { Database } from "../core/database.ts";
import { addService } from "./chart.ts";

export async function addConnector(
	chart: string,
	database: Database,
): Promise<void> {
	await addService(chart, "connector.yaml", values(database));
}

function values(database: Database): string {
	const settings = Object.entries(database).map(
		([name, value]) => `  ${name}: ${JSON.stringify(value)}\n`,
	);
	return `connector:
  # The connector's image
  image: ""
# The database the connector reads. Its password is in passwordSecret, under the key password.
database:
${settings.join("")}`;
}
