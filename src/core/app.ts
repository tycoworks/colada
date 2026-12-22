// An app, which exposes the reads and operations it names and nothing else
import type * as restate from "@restatedev/restate-sdk";
import type { z } from "zod";

// What a client can do, and what serve() needs to run it
interface Handler {
	input: z.ZodObject;
	// Each operation's run takes its own input type, which only any lets one type hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	run: (ctx: restate.Context, input: any) => Promise<void>;
}

// A workflow, as workflow() gives it
export interface Workflow {
	name: string;
	// Restate objects with their own handlers, which only any lets one list hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	internals: restate.VirtualObjectDefinition<string, any>[];
	insert: Handler;
	update: Handler;
}

// Something a client can do, on a workflow
type Operation = Handler & { workflow: Workflow };

// A table or view a client reads, as a query and as a subscription
interface Read {
	read: object;
}

// Reads a table or view that table() or view() bound
export function read(binding: object): Read {
	return { read: binding };
}

// Inserts a row, which starts its workflow
export function insert(workflow: Workflow): Operation {
	return { workflow, ...workflow.insert };
}

// Sets a row's status, which sends its workflow the event that moves it there
export function update(workflow: Workflow): Operation {
	return { workflow, ...workflow.update };
}

// Each read and operation clients can use, under the name given
export type App = Record<string, Read | Operation>;

export function app(exposed: App): App {
	return exposed;
}
