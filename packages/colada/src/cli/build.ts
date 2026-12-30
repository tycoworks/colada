// colada build: writes what Kubernetes needs to run an app
import type { App, Config, View } from "@tycoworks/colada-sdk";
import { getColumns, getViewName } from "drizzle-orm";
import { mkdir, rm } from "node:fs/promises";
import { imageOf, type Service, ServiceName, writeValues } from "./chart.ts";
import { writeSchema } from "./schema.ts";
import { readApp, readConfig } from "./settings.ts";
import { checkTypes } from "./types.ts";
import { bundleWorker } from "./worker.ts";

// The folder a build writes to. It's colada's own, so a build can clear what's there.
export const DIR = ".colada";
// What an app or a function can be called, since an engine can refuse other names once the worker is running. A dash is
// kept for the names that the worker makes from an app's.
const NAME = /^[a-zA-Z][a-zA-Z0-9_]*$/;

export async function build(
	appFile: string,
	configFile: string,
): Promise<void> {
	checkTypes(appFile, configFile);
	const app = await readApp(appFile);
	checkNames(app);
	checkKeys(app);
	const config = await readConfig(configFile);
	const services = [
		connector(config),
		gateway(app, config),
		worker(app, config),
	].filter((service) => service !== undefined);
	await rm(DIR, { recursive: true, force: true });
	await mkdir(DIR);
	if (services.some((service) => service.name === ServiceName.Worker)) {
		await bundleWorker(appFile, DIR);
	}
	await writeValues(DIR, services);
}

// Throws if the app or one of its functions has a name that can't be used
function checkNames({ name: app, api: { functions = {} } }: App): void {
	const names = [app, ...Object.keys(functions)];
	const misnamed = names.find((name) => !NAME.test(name));
	if (misnamed !== undefined) {
		throw new Error(
			`The name '${misnamed}' can't be used. Start it with a letter, and use only letters, digits, and underscores.`,
		);
	}
}

// Throws if a view that clients read, or that a trigger follows, has no key to tell its rows apart. The types can't check
// it, since Drizzle's type for a view doesn't say which columns are its key.
function checkKeys({
	api: { queries = {}, subscriptions = {} },
	triggers = {},
}: App): void {
	for (const [name, view] of Object.entries(queries)) {
		checkKey(view, `query '${name}'`);
	}
	for (const [name, view] of Object.entries(subscriptions)) {
		checkKey(view, `subscription '${name}'`);
	}
	for (const [name, { view }] of Object.entries(triggers)) {
		checkKey(view, `trigger '${name}'`);
	}
}

function checkKey(view: View, reader: string): void {
	const columns = Object.values(getColumns(view));
	if (!columns.some(({ primary }) => primary)) {
		throw new Error(
			`The ${reader} needs '${getViewName(view)}' to have a key. Mark each column of the key with .primaryKey().`,
		);
	}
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
	if (isEmpty(api.functions) && isEmpty(triggers)) {
		return undefined;
	}
	if (config.engine === undefined) {
		throw new Error(
			"Functions and triggers need an engine. Add 'engine' to the config.",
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
