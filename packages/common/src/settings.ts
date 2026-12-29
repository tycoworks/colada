// The settings that this package's own code uses, and the one place that reads any from the environment
import { z } from "zod";

export const PORT = z.coerce.number().int().min(1).max(65535);

// What every service runs with
export const SERVICE = z.object({
	PORT,
	METRICS_PORT: PORT,
	LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
	// Where to send traces. None are sent if it's empty.
	OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default(""),
});
export type ServiceSettings = z.infer<typeof SERVICE>;

// What it takes to call the connector
export const CONNECTOR_CLIENT = z.object({ CONNECTOR_URL: z.url() });

// Reads the settings that a type describes, or stops with an error that names each mistake
export function readSettings<T>(type: z.ZodType<T>): T {
	const { success, data, error } = type.safeParse(process.env);
	if (!success) {
		throw new Error(`The settings have a mistake\n${z.prettifyError(error)}`);
	}
	return data;
}
