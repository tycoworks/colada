// How Restate runs an app's operations. tycostream serves the reads.
import * as restate from "@restatedev/restate-sdk";
import {
	valueOf,
	type Engine,
	type Setting,
	type Workflow,
} from "../../core/index.ts";
import { machine, type Machine } from "./machine.ts";

// Serves an app's operations, each under its name, with its input type named after it. Each workflow's
// machine is built once, as the worker starts. A table's operations are one Restate service, and the
// machine they use runs beside them, where clients can't call it. tycostream serves the reads, from the
// schema.yaml `colada build` writes. Restate calls them on port.
export function run(port: Setting): Engine["run"] {
	return async (app, db) => {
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
		await restate.serve({
			port: Number(valueOf(port)),
			services: [...tables].flatMap(([rows, handlers]) => [
				// Each handler takes its own input, which Restate's types can't hold in one record
				restate.service({
					name: `${rows.name}_mutations`,
					handlers: handlers as restate.ServiceOpts<Record<string, never>>,
				}),
				...rows.internals,
			]),
		});
	};
}
