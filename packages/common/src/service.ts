// Runs a service, from its first line of log to its last
import {
	detectResources,
	serviceNameEnvDetector,
} from "@opentelemetry/resources";
import type { z } from "zod";
import { log } from "./log.ts";
import { serveMetrics } from "./metrics.ts";
import { readSettings, type ServiceSettings } from "./settings.ts";
import { startTracing } from "./tracing.ts";

// Runs a service until Kubernetes stops it, with its metrics on a port of their own. The type describes its settings.
// serve starts the service, and returns the function that stops it.
export async function runService<T extends ServiceSettings>(
	type: z.ZodType<T>,
	serve: (settings: T) => Promise<() => void>,
): Promise<void> {
	const settings = readSettings(type);
	log.level = settings.LOG_LEVEL;
	// Names the service in its traces and metrics
	const resource = detectResources({ detectors: [serviceNameEnvDetector] });
	startTracing(resource, settings.OTEL_EXPORTER_OTLP_ENDPOINT);
	const stopMetrics = await serveMetrics(settings.METRICS_PORT, resource);
	const stop = await serve(settings);
	log.info({ port: settings.PORT }, "Listening");
	stopOnSigterm(() => {
		stop();
		stopMetrics();
	});
}

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
function stopOnSigterm(stop: () => void): void {
	process.on("SIGTERM", () => {
		log.info("Stopping");
		stop();
	});
}
