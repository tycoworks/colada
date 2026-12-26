// Checks what a caller gave in a filter, which can be anything JSON holds. The errors leave out the values, since
// they're logged.
import type { JsonValue } from "@bufbuild/protobuf";
import { Operator, PostgresType, type Column } from "@tycoworks/colada-common";
import { InvalidRequestError } from "../database/types.ts";

const JSON_TYPES: PostgresType[] = [PostgresType.Json, PostgresType.Jsonb];

export function partsOf(given: JsonValue): [string, JsonValue][] {
	refuseNull(given);
	if (typeof given !== "object" || Array.isArray(given)) {
		throw new InvalidRequestError(
			"Each part of a filter has to be an object, such as { _eq: 1 }",
		);
	}
	return Object.entries(given);
}

export function listOf(given: JsonValue): JsonValue[] {
	refuseNull(given);
	if (!Array.isArray(given)) {
		throw new InvalidRequestError(
			"A filter has one value where it needs a list",
		);
	}
	return given;
}

export function booleanOf(given: JsonValue): boolean {
	refuseNull(given);
	if (typeof given !== "boolean") {
		throw new InvalidRequestError(
			`'${Operator.IsNull}' has to be true or false`,
		);
	}
	return given;
}

// One value to compare a column with. The database reads JSON as text.
export function valueOf({ type }: Column, given: JsonValue): JsonValue {
	refuseNull(given);
	if (JSON_TYPES.includes(type)) {
		return JSON.stringify(given);
	}
	if (typeof given === "object") {
		throw new InvalidRequestError(
			`A column of type ${type} can't be compared with a list or an object`,
		);
	}
	return given;
}

// SQL would match no rows with a null, which looks the same as finding none
function refuseNull(given: JsonValue): asserts given is NonNullable<JsonValue> {
	if (given === null) {
		throw new InvalidRequestError(
			`A filter can't have a null in it. To find nulls, use '${Operator.IsNull}'`,
		);
	}
}
