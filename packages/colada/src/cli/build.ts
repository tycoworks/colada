// colada build: writes what Kubernetes needs to run an app
import { imageOf, type Service, ServiceName, writeChart } from "./chart.ts";
import { writeSchema } from "./schema.ts";
import { readSettings } from "./settings.ts";
import { bundleWorker } from "./worker.ts";

export async function build(
	app: string,
	dir: string,
	name: string,
): Promise<void> {
	const { port, database, queries, subscriptions } = await readSettings(app);
	// The services the app needs, each with the settings its own chart takes
	const services: Service[] = [];
	if (port !== undefined) {
		await bundleWorker(app, dir, name);
		services.push({ name: ServiceName.Worker, settings: { port } });
	}
	if (database !== undefined) {
		const schema = writeSchema({ queries, subscriptions });
		services.push(
			{
				name: ServiceName.Connector,
				settings: { image: imageOf(ServiceName.Connector), database },
			},
			{
				name: ServiceName.Gateway,
				settings: { image: imageOf(ServiceName.Gateway), schema },
			},
		);
	}
	await writeChart(dir, name, services);
}
