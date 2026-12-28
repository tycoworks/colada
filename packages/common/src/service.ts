// Runs a service, from its first line of log to its last
import { envInteger } from "./env.ts";
import { log } from "./log.ts";
import { stopOnSigterm } from "./stop.ts";
import { startTracing } from "./tracing.ts";

// Serves on the port that a setting names, until Kubernetes stops it. What serves it returns the function that stops it.
export async function runService(
	portSetting: string,
	serve: (port: number) => Promise<() => void>,
): Promise<void> {
	startTracing();
	const port = envInteger(portSetting);
	const stop = await serve(port);
	log.info({ port }, "Listening");
	stopOnSigterm(stop);
}
