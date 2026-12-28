// Reads a service's settings from its environment, the one place that does, and stops the service if one is
// missing or wrong
import assert from "node:assert/strict";

export function env(name: string, fallback?: string): string {
	const value = process.env[name] ?? fallback;
	assert(value !== undefined, `${name} isn't set`);
	return value;
}

export function envInteger(name: string): number {
	const value = env(name);
	assert(/^\d+$/.test(value), `${name} must be a whole number`);
	return Number(value);
}
