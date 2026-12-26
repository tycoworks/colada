// The app's Helm chart, which starts empty and gets one service at a time
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { copyTemplate } from "./template.ts";

const CHART = "chart";
// The names Helm looks for in a chart
const ABOUT = "Chart.yaml";
const VALUES = "values.yaml";
const TEMPLATES = "templates";
// The chart's version, which changes when the chart's own files do
const CHART_VERSION = "0.1.0";

// Starts the chart, and returns its folder. The last build's chart goes first, so a service the app no longer
// needs goes with it.
export async function startChart(dir: string, name: string): Promise<string> {
	const chart = join(dir, CHART);
	await rm(chart, { recursive: true, force: true });
	await mkdir(join(chart, TEMPLATES), { recursive: true });
	await writeFile(join(chart, ABOUT), about(name));
	return chart;
}

// Adds a service: the file that runs it on Kubernetes, and the values that file reads
export async function addService(
	chart: string,
	file: string,
	values: string,
): Promise<void> {
	await copyTemplate(file, join(chart, TEMPLATES));
	await appendFile(join(chart, VALUES), values);
}

function about(name: string): string {
	return `apiVersion: v2
name: ${name}
version: ${CHART_VERSION}
`;
}
