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

// Gives a function that starts timing something. That one gives the function that stops it, and counts it under some
// labels. It's in milliseconds, since that's what OpenTelemetry's own ranges suit. The name has to say so, as
// Prometheus's names do, because the exporter doesn't add the unit.
export function createTimer(meter: Meter, name: string, description: string) {
	const durations = meter.createHistogram(name, { description, unit: "ms" });
	return () => {
		const start = performance.now();
		return (labels: Attributes) => {
			durations.record(performance.now() - start, labels);
		};
	};
}
