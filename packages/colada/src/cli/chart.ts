// The app's Helm chart, which holds the chart of each service the app needs, and passes it its settings
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";
import colada from "../../package.json" with { type: "json" };

// The services' own charts, which colada's build copies here from their packages
const SERVICES = new URL("../charts/", import.meta.url);
const CHART = "chart";
// Where colada's own images are published
const REGISTRY = "ghcr.io/tycoworks";
// The names Helm looks for in a chart
const ABOUT = "Chart.yaml";
const VALUES = "values.yaml";
const CHARTS = "charts";
// Quotes all text, since Helm would read some of it as something else, such as 1_000 as a number
const QUOTED = {
	defaultStringType: "QUOTE_DOUBLE",
	defaultKeyType: "PLAIN",
} as const;
// The chart's version, which changes when what's written here does
const VERSION = "0.1.0";

// The services that have a chart, each named after it
export const ServiceName = {
	Worker: "worker",
	Connector: "connector",
	Gateway: "gateway",
} as const;
export type ServiceName = (typeof ServiceName)[keyof typeof ServiceName];

export interface Service {
	name: ServiceName;
	settings: object;
}

// The image of a service that's the same for every app. It has colada's own version, since they're released together.
export function imageOf(name: ServiceName): string {
	return `${REGISTRY}/colada-${name}:${colada.version}`;
}

// The last build's chart goes first, so a service the app no longer needs goes with it
export async function writeChart(
	dir: string,
	name: string,
	services: Service[],
): Promise<void> {
	const chart = join(dir, CHART);
	await rm(chart, { recursive: true, force: true });
	await mkdir(chart, { recursive: true });
	for (const service of services) {
		await copyChart(service, join(chart, CHARTS));
	}
	await writeFile(join(chart, ABOUT), stringify(about(name, services), QUOTED));
	await writeFile(join(chart, VALUES), stringify(values(services), QUOTED));
}

async function copyChart({ name }: Service, charts: string): Promise<void> {
	await cp(new URL(name, SERVICES), join(charts, name), { recursive: true });
}

function about(name: string, services: Service[]): object {
	return {
		apiVersion: "v2",
		name,
		version: VERSION,
		// Helm wants each chart inside this one listed. Its version is whichever was copied in.
		dependencies: services.map((service) => ({
			name: service.name,
			version: "*",
		})),
	};
}

// Helm gives each service's chart the values under its name
function values(services: Service[]): object {
	return Object.fromEntries(
		services.map(({ name, settings }) => [name, settings]),
	);
}
