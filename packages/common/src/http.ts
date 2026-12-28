// Serves HTTP/1, which clients, Kubernetes, and Prometheus use
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";

// Serves on a port, and returns the function that stops it. Stopping ends the open requests.
export async function serveHttp(
	port: number,
	answer: RequestListener,
): Promise<() => void> {
	const server = createServer(answer);
	server.listen(port);
	await once(server, "listening");
	return () => {
		server.close();
		server.closeAllConnections();
	};
}
