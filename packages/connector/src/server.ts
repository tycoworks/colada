import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import { once } from "node:events";
import { createServer, type Http2Server } from "node:http2";

// Serves ConnectorService over gRPC on a port. A method with no code here is answered as unimplemented.
export async function serve(port: number): Promise<Http2Server> {
	const server = createServer(
		connectNodeAdapter({
			routes: (router) => router.service(ConnectorService, {}),
		}),
	);
	server.listen(port);
	await once(server, "listening");
	return server;
}
