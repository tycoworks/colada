// A mutation: work that runs to the end, given a context and its args, as Convex writes one. An app
// lists the ones clients can call, and the rest are internal. An engine runs it.
import type { z } from "zod";
import type { MutationCtx } from "./context.ts";

export interface Mutation<S extends z.ZodType = z.ZodType, R = unknown> {
	// The args it takes, as a schema, such as one from Drizzle's createInsertSchema
	args: S;
	// The key that makes the same call, sent again, run once, such as a trade's id
	idempotencyKey?: (args: z.infer<S>) => string;
	handler: (ctx: MutationCtx, args: z.infer<S>) => Promise<R>;
	// Runs once the handler fails for good, such as to write a failed status
	failed?: (ctx: MutationCtx, args: z.infer<S>) => Promise<void>;
}

export function mutation<S extends z.ZodType, R>(
	definition: Mutation<S, R>,
): Mutation<S, R> {
	return definition;
}
