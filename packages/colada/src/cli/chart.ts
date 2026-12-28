// What an app gives colada's Helm chart, which is the same for every app
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";
import colada from "../../package.json" with { type: "json" };

// Where colada's own images are published
const REGISTRY = "ghcr.io/tycoworks";
const VALUES = "values.yaml";
// Quotes all text, since Helm would read some of it as something else, such as 1_000 as a number
const QUOTED = {
	defaultStringType: "QUOTE_DOUBLE",
	defaultKeyType: "PLAIN",
} as const;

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

// Turns on each service the app needs, since the chart leaves out the rest
export async function writeValues(
	dir: string,
	services: Service[],
): Promise<void> {
	const values = Object.fromEntries(
		services.map(({ name, settings }) => [
			name,
			{ enabled: true, ...settings },
		]),
	);
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, VALUES), stringify(values, QUOTED));
}
