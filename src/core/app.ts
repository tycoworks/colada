// An app, which exposes the reads and operations it names and nothing else
import type * as restate from "@restatedev/restate-sdk";
import type { PgTable, PgView } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { Machine } from "./machine.ts";

// What an operation gets while it runs, which it passes on to the machine it calls. Restate gives it
// today.
export type OperationContext = restate.Context;

// Something a client can do to a machine's rows, and what serve() needs to run it
export interface Operation {
	machine: Machine;
	input: z.ZodObject;
	// Each operation's run takes its own input type, which only any lets one type hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	run: (ctx: OperationContext, input: any) => Promise<void>;
}

// A Drizzle table or view a client reads, as a query and as a subscription
interface Read {
	read: PgTable | PgView;
}

export function read(source: Read["read"]): Read {
	return { read: source };
}

// Each read and operation clients can use, under the name given
export type App = Record<string, Read | Operation>;

export function app(exposed: App): App {
	return exposed;
}
