// What a mutation can use while it runs
import type { Db } from "./db.ts";

export interface Context {
	db: Db;
	log: Log;
}

// Writes to the worker's log, where each entry says which call it's from
export interface Log {
	debug(message: string, ...details: unknown[]): void;
	info(message: string, ...details: unknown[]): void;
	warn(message: string, ...details: unknown[]): void;
	error(message: string, ...details: unknown[]): void;
}
