// What work gets while it runs. An engine gives it.
import type { z } from "zod";
import type { Db } from "./config.ts";
import type { Mutation } from "./mutation.ts";
import type { Queue } from "./queue.ts";

// What a mutation's handler gets
export interface MutationCtx {
	// Runs fn once with the app's database, and records its result. A retry gets the recorded result, and
	// fn doesn't run again. It's the only place a mutation reaches the database.
	step: <T>(name: string, fn: (db: Db) => Promise<T>) => Promise<T>;
	// Runs a mutation in the queue's turn for the key, once the key's earlier work is done
	push: <S extends z.ZodType>(
		queue: Queue,
		key: string,
		mutation: Mutation<S>,
		args: z.infer<S>,
	) => Promise<void>;
	// Runs a mutation once the seconds are up
	after: <S extends z.ZodType>(
		seconds: number,
		mutation: Mutation<S>,
		args: z.infer<S>,
	) => Promise<void>;
}
