// colada build: writes what Kubernetes needs to run an app
import { type Service, ServiceName, writeChart } from "./chart.ts";
import { writeSchema } from "./schema.ts";
import { type Settings, readSettings } from "./settings.ts";
import { bundleWorker } from "./worker.ts";

export async function build(
	app: string,
	dir: string,
	name: string,
): Promise<void> {
	const settings = await readSettings(app);
	await bundleWorker(app, dir, name);
	await writeChart(dir, name, servicesFor(settings));
}

// The services the app needs, each with the settings its own chart takes
function servicesFor(settings: Settings): Service[] {
	const { port, database, queries, subscriptions } = settings;
	const services: Service[] = [
		{ name: ServiceName.Worker, settings: { port } },
	];
	if (database !== undefined) {
		services.push({
			name: ServiceName.Connector,
			settings: { database, schema: writeSchema({ queries, subscriptions }) },
		});
	}
	return services;
}
