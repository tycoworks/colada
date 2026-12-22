// The server that runs an app. Restate runs the operations today, and tycostream serves the reads.
import * as restate from "@restatedev/restate-sdk";
import type { App, Machine } from "../core/index.ts";

// Serves an app's operations, each under its name, with its input type named after it. A table's
// operations are one Restate service, and the machine they use runs beside them, where clients can't
// call it. tycostream serves the reads, from the schema.yaml `colada build` writes.
export function serve(app: App): Promise<number> {
	const tables = new Map<Machine, Record<string, unknown>>();
	for (const [name, operation] of Object.entries(app)) {
		if ("read" in operation) continue;
		const { machine, input, run } = operation;
		const handlers = tables.get(machine) ?? {};
		handlers[name] = restate.handlers.handler(
			{ input: restate.serde.schema(input.meta({ title: `${name}_input` })) },
			run,
		);
		tables.set(machine, handlers);
	}
	return restate.serve({
		services: [...tables].flatMap(([machine, handlers]) => [
			// Each handler takes its own input, which Restate's types can't hold in one record
			restate.service({
				name: `${machine.name}_mutations`,
				handlers: handlers as restate.ServiceOpts<Record<string, never>>,
			}),
			...machine.internals,
		]),
	});
}
