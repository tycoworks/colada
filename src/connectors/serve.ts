// The server that runs an app. Restate runs the operations today, and tycostream serves the reads.
import * as restate from "@restatedev/restate-sdk";
import type { App, Workflow } from "../core/app.ts";

// Serves an app's operations, each under its name, with its input type named after it. A table's
// operations are one Restate service, and each workflow they use runs beside them, where clients can't
// call it. tycostream serves the reads, from the schema.yaml `colada build` writes.
export function serve(app: App): Promise<number> {
	const tables = new Map<Workflow, Record<string, unknown>>();
	for (const [name, operation] of Object.entries(app)) {
		if ("read" in operation) continue;
		const { workflow, input, run } = operation;
		const handlers = tables.get(workflow) ?? {};
		handlers[name] = restate.handlers.handler(
			{ input: restate.serde.schema(input.meta({ title: `${name}_input` })) },
			run,
		);
		tables.set(workflow, handlers);
	}
	return restate.serve({
		services: [...tables].flatMap(([workflow, handlers]) => [
			// Each handler takes its own input, which Restate's types can't hold in one record
			restate.service({
				name: `${workflow.name}_mutations`,
				handlers: handlers as restate.ServiceOpts<Record<string, never>>,
			}),
			...workflow.internals,
		]),
	});
}
