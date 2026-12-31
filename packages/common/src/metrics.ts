// Counts what a service does, as OpenTelemetry metrics that Prometheus reads
import { metrics, type Attributes, type Meter } from "@opentelemetry/api";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import type { Resource } from "@opentelemetry/resources";
import { MeterProvider } from "@opentelemetry/sdk-metrics";
import { serveHttp } from "./http.ts";

// Serves the metrics on a port, and returns the function that stops it. Only a meter made after this counts anything.
export async function serveMetrics(
	port: number,
	resource: Resource,
): Promise<() => void> {
	const exporter = new PrometheusExporter({ preventServerStart: true });
	metrics.setGlobalMeterProvider(
		new MeterProvider({ resource, readers: [exporter] }),
	);
	return serveHttp(port, (request, response) => {
		exporter.getMetricsRequestHandler(request, response);
	});
}

// Returns a function that starts a timer. That one returns a function that stops the timer, and records the time under
// some labels. Times are in milliseconds, to suit OpenTelemetry's own ranges. The exporter doesn't add the unit, so the
// name has to say it.
export function createTimer(meter: Meter, name: string, description: string) {
	const durations = meter.createHistogram(name, { description, unit: "ms" });
	return () => {
		const start = performance.now();
		return (labels: Attributes) => {
			durations.record(performance.now() - start, labels);
		};
	};
}
