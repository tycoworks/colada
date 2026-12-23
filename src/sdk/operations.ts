// What a client can do to a workflow's rows
import type { Operation, Workflow } from "../core/index.ts";

// Inserts a row, which starts its workflow
export function insert(workflow: Workflow): Operation {
	return { insert: workflow };
}

// Sets a row's status, which sends its workflow the event that moves it there
export function update(workflow: Workflow): Operation {
	return { update: workflow };
}
