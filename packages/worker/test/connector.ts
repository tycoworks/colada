// A stand-in for the connector, whose queries give the same rows
import type { Connector, RowValues } from "@tycoworks/colada-common";
import assert from "node:assert/strict";

export function createConnector(rows: RowValues[]): Connector {
	return {
		isReady: () => Promise.resolve(true),
		query: () => Promise.resolve(rows),
		subscribe: () => assert.fail("The worker doesn't subscribe"),
	};
}
