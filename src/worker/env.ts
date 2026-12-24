// Reads a setting from the worker's environment, the one place that does, and stops the worker if it
// isn't set
import assert from "node:assert/strict";

export function env(name: string): string {
	const value = process.env[name];
	assert(value !== undefined, `${name} isn't set`);
	return value;
}
