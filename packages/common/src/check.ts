// Checks what comes from outside the code, such as a file or the environment
import { z } from "zod";

// Gives a value the type it's meant to have, or throws with every mistake in it, and the place it came from
export function check<T>(type: z.ZodType<T>, value: unknown, place: string): T {
	const { success, data, error } = type.safeParse(value);
	if (!success) {
		throw new Error(`There's a mistake in ${place}\n${z.prettifyError(error)}`);
	}
	return data;
}
