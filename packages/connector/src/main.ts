import { env } from "./env.ts";
import { serve } from "./server.ts";

const port = Number(env("CONNECTOR_PORT"));
const server = await serve(port);
console.log(`Listening on ${String(port)}`);

// A container's first process ignores SIGTERM unless it handles it. The server stops taking calls, and
// the process exits once the open ones end.
process.on("SIGTERM", () => {
	server.close();
});
