// Runs a service, from its first line of log to its last
import {
	detectResources,
	serviceNameEnvDetector,
} from "@opentelemetry/resources";
import { envInteger } from "./env.ts";
import { log } from "./log.ts";
import { serveMetrics } from "./metrics.ts";
import { startTracing } from "./tracing.ts";

// Serves on the port that a setting names, until Kubernetes stops it, with its metrics on a port of their own. What
// serves it returns the function that stops it.
export async function runService(
	portSetting: string,
	serve: (port: number) => Promise<() => void>,
): Promise<void> {
	// Names the service in its traces and metrics
	const resource = detectResources({ detectors: [serviceNameEnvDetector] });
	startTracing(resource);
	const stopMetrics = await serveMetrics(envInteger("METRICS_PORT"), resource);
	const port = envInteger(portSetting);
	const stop = await serve(port);
	log.info({ port }, "Listening");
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
