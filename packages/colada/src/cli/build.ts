// colada build: writes what Kubernetes needs to run an app
import type { App } from "../app/app.ts";
import type { Config } from "../config/config.ts";
import { imageOf, type Service, ServiceName, writeValues } from "./chart.ts";
import { writeSchema } from "./schema.ts";
import { readApp, readConfig } from "./settings.ts";
import { checkTypes } from "./types.ts";
import { bundleWorker } from "./worker.ts";

export async function build(
	appFile: string,
	configFile: string,
	dir: string,
	name: string,
): Promise<void> {
	checkTypes(appFile, configFile);
	const app = await readApp(appFile);
	const config = await readConfig(configFile);
	const services = [
		connector(config),
		gateway(app, config),
		worker(app, config),
	].filter((service) => service !== undefined);
	if (services.some((service) => service.name === ServiceName.Worker)) {
		await bundleWorker(appFile, dir, name);
	}
	await writeValues(dir, services);
}

// Each of these gives a service the settings its own chart takes, or nothing if the app doesn't need it

function connector({ database }: Config): Service | undefined {
	if (database === undefined) {
		return undefined;
	}
	const image = imageOf(ServiceName.Connector);
	return { name: ServiceName.Connector, settings: { image, database } };
}

function gateway(
	{ api: { queries = {}, subscriptions = {} } }: App,
	config: Config,
): Service | undefined {
	if (isEmpty(queries) && isEmpty(subscriptions)) {
		return undefined;
	}
	if (config.database === undefined) {
		throw new Error(
			"Queries and subscriptions need a database. Add 'database' to the config.",
		);
	}
	if (config.gateway === undefined) {
		throw new Error(
			"Queries and subscriptions need a gateway. Add 'gateway' to the config.",
		);
	}
	const image = imageOf(ServiceName.Gateway);
	const schema = writeSchema({ queries, subscriptions });
	return {
		name: ServiceName.Gateway,
		settings: { image, ...config.gateway, schema },
	};
}

function worker({ api, triggers }: App, config: Config): Service | undefined {
	if (isEmpty(api.mutations) && isEmpty(triggers)) {
		return undefined;
	}
	if (config.engine === undefined) {
		throw new Error(
			"Mutations and triggers need an engine. Add 'engine' to the config.",
		);
	}
	if (config.database === undefined && !isEmpty(triggers)) {
		throw new Error("Triggers need a database. Add 'database' to the config.");
	}
	if (config.triggers === undefined && !isEmpty(triggers)) {
		throw new Error("Triggers need heartbeats. Add 'triggers' to the config.");
	}
	return {
		name: ServiceName.Worker,
		settings: { ...config.engine, ...config.triggers },
	};
}

function isEmpty(record: object = {}): boolean {
	return Object.keys(record).length === 0;
}
