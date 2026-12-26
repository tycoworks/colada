// colada build: writes what Kubernetes needs to run an app. Each service goes in only if the app needs it.
import { startChart } from "./chart.ts";
import { addConnector } from "./connector.ts";
import { readSettings } from "./settings.ts";
import { addWorker, bundleWorker } from "./worker.ts";

export async function build(
	app: string,
	dir: string,
	name: string,
): Promise<void> {
	const { port, database } = await readSettings(app);
	await bundleWorker(app, dir, name);
	const chart = await startChart(dir, name);
	await addWorker(chart, port);
	if (database !== undefined) {
		await addConnector(chart, database);
	}
}
