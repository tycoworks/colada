// colada build: writes what Kubernetes needs to run an app
import { imageOf, type Service, ServiceName, writeValues } from "./chart.ts";
import { writeSchema } from "./schema.ts";
import { readApp, readConfig } from "./settings.ts";
import { bundleWorker } from "./worker.ts";

export async function build(
	app: string,
	config: string,
	dir: string,
	name: string,
): Promise<void> {
	const { queries, subscriptions } = await readApp(app);
	const { database, engine } = await readConfig(config);
	// The services the app needs, each with the settings its own chart takes
	const services: Service[] = [];
	if (engine !== undefined) {
		await bundleWorker(app, dir, name);
		services.push({
			name: ServiceName.Worker,
			settings: { port: engine.port },
		});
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
	await writeValues(dir, services);
}
