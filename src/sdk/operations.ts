// What a client can do to a workflow's rows, with the inputs Hasura gives a table's mutations
import type { Operation } from "../core/index.ts";
import type { Workflow } from "./workflow.ts";

// Inserts a row, which starts its workflow
export function insert(workflow: Workflow): Operation {
	return { machine: workflow.machine, ...workflow.insert };
}

// Sets a row's status, which sends its workflow the event that moves it there
export function update(workflow: Workflow): Operation {
	return { machine: workflow.machine, ...workflow.update };
}
