// The server that runs an app. Restate runs the operations today, and tycostream serves the reads.
import * as restate from "@restatedev/restate-sdk";
import { withReplicas } from "drizzle-orm/pg-core";
import type { App, Workflow } from "../../core/index.ts";
import { machine, type Machine } from "./machine.ts";

// Serves an app's operations, each under its name, with its input type named after it. Each workflow's
// machine is built once, as the server starts. A table's operations are one Restate service, and the
// machine they use runs beside them, where clients can't call it. tycostream serves the reads, from the
// schema.yaml `colada build` writes.
export function serve(app: App): Promise<number> {
	// Writes and reads go to the primary. A read of the replica's views goes to db.$replica.
	const db = withReplicas(app.config.primary.connect(), [
		app.config.replica.connect(),
	]);
	const machines = new Map<Workflow, Machine>();
	const tables = new Map<Machine, Record<string, unknown>>();
	for (const [name, operation] of Object.entries(app.exposed)) {
		if ("read" in operation) continue;
		const workflow =
			"insert" in operation ? operation.insert : operation.update;
		const rows = machines.get(workflow) ?? machine(workflow, db);
		machines.set(workflow, rows);
		const { input, run } = "insert" in operation ? rows.insert : rows.update;
		const handlers = tables.get(rows) ?? {};
		handlers[name] = restate.handlers.handler(
			{ input: restate.serde.schema(input.meta({ title: `${name}_input` })) },
			run,
		);
		tables.set(rows, handlers);
	}
	return restate.serve({
		services: [...tables].flatMap(([rows, handlers]) => [
			// Each handler takes its own input, which Restate's types can't hold in one record
			restate.service({
				name: `${rows.name}_mutations`,
				handlers: handlers as restate.ServiceOpts<Record<string, never>>,
			}),
			...rows.internals,
		]),
	});
}
