// Stops a service when Kubernetes tells it to
import { log } from "./log.ts";

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
export function stopOnSigterm(stop: () => void): void {
	process.on("SIGTERM", () => {
		log.info("Stopping");
		stop();
	});
}
