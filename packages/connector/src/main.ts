import { serve } from "./api/server.ts";
import { dummy } from "./database/dummy.ts";
import { env } from "./env.ts";

const port = Number(env("CONNECTOR_PORT"));
const stop = await serve(port, dummy);
console.log(`Listening on ${String(port)}`);

// A container's first process ignores SIGTERM unless it handles it. The process exits once the server has
// stopped.
process.on("SIGTERM", stop);
