// Requests that are refused before the database is asked, and a database that can't be reached
import type { MessageInitShape } from "@bufbuild/protobuf";
import { Code } from "@connectrpc/connect";
import type { SelectionSchema } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { materialize } from "../src/database/materialize.ts";
import { start } from "./connector.ts";

type Selection = MessageInitShape<typeof SelectionSchema>;

const MAX_SUBSCRIPTIONS = 2;

const NULL_MESSAGE =
	"A filter can't have a null in it. To find nulls, use '_is_null'";
const LIST_MESSAGE = "A filter has one value where it needs a list";
const OBJECT_MESSAGE =
	"Each part of a filter has to be an object, such as { _eq: 1 }";

// Each mistake in a selection, and what the error says about it
const MISTAKES: [string, Selection | undefined, string][] = [
	["no selection", undefined, "A selection needs at least one column"],
	["no columns", { columns: [] }, "A selection needs at least one column"],
	[
		"an unknown column",
		{ columns: ["id", "name"] },
		"'positions' has no column 'name'",
	],
	[
		"a sort by an unknown column",
		{ columns: ["id"], orderBy: [{ column: "name", direction: "asc" }] },
		"'positions' has no column 'name'",
	],
	[
		"a sort that says no direction",
		{ columns: ["id"], orderBy: [{ column: "id" }] },
		"'' isn't a way to sort. It can be asc, asc_nulls_first, asc_nulls_last, desc, desc_nulls_first, desc_nulls_last",
	],
	[
		"a negative limit",
		{ columns: ["id"], limit: -1 },
		"'limit' can't be negative",
	],
	[
		"a negative offset",
		{ columns: ["id"], offset: -1 },
		"'offset' can't be negative",
	],
	[
		"a filter on an unknown column",
		{ columns: ["id"], where: { _not: { name: {} } } },
		"'positions' has no column 'name'",
	],
	[
		"an unknown comparison",
		{ columns: ["id"], where: { id: { _is: 1 } } },
		"'id' can't be compared with '_is'",
	],
	[
		"a comparison that's only for text",
		{ columns: ["id"], where: { status: { _like: "O%" } } },
		"'status' can't be compared with '_like'",
	],
	[
		"a null for a value",
		{ columns: ["id"], where: { id: { _eq: null } } },
		NULL_MESSAGE,
	],
	[
		"a null for JSON",
		{ columns: ["id"], where: { details: { _eq: null } } },
		NULL_MESSAGE,
	],
	[
		"a null in a list",
		{ columns: ["id"], where: { id: { _nin: [1, null] } } },
		NULL_MESSAGE,
	],
	[
		"a null for a column",
		{ columns: ["id"], where: { id: null } },
		NULL_MESSAGE,
	],
	[
		"a null for filters",
		{ columns: ["id"], where: { _or: null } },
		NULL_MESSAGE,
	],
	[
		"a value for a list",
		{ columns: ["id"], where: { id: { _in: 1 } } },
		LIST_MESSAGE,
	],
	[
		"a filter for a list of them",
		{ columns: ["id"], where: { _and: {} } },
		LIST_MESSAGE,
	],
	[
		"a value for a comparison",
		{ columns: ["id"], where: { id: 1 } },
		OBJECT_MESSAGE,
	],
	[
		"a list for a filter",
		{ columns: ["id"], where: { _not: [] } },
		OBJECT_MESSAGE,
	],
	[
		"a list for a value",
		{ columns: ["id"], where: { id: { _eq: [1] } } },
		"A column of type int4 can't be compared with a list or an object",
	],
	[
		"a value that isn't true or false",
		{ columns: ["id"], where: { id: { _is_null: "no" } } },
		"'_is_null' has to be true or false",
	],
];

let connector: Awaited<ReturnType<typeof start>>;

await describe("a connector whose database can't be reached", async () => {
	before(async () => {
		connector = await start(
			materialize({
				host: "localhost",
				port: 1,
				user: "materialize",
				password: "",
				name: "materialize",
				maxQueries: 1,
				maxSubscriptions: MAX_SUBSCRIPTIONS,
				connectionTimeoutMs: 2_000,
			}),
		);
	});
	after(() => {
		connector.stop();
	});

	for (const [mistake, selection, rawMessage] of MISTAKES) {
		await test(`refuses ${mistake}`, async () => {
			const request = { from: "positions", selection };
			const refused = { code: Code.InvalidArgument, rawMessage };
			await assert.rejects(query(request), refused);
			await assert.rejects(subscribe(request), refused);
		});
	}

	await test("refuses a subscription without the view's key", async () => {
		const selection = { columns: ["symbol"] };
		await assert.rejects(subscribe({ from: "positions", selection }), {
			code: Code.InvalidArgument,
			rawMessage: "A subscription to 'positions' has to select its key, 'id'",
		});
	});

	await test("says it's unavailable", async () => {
		const unavailable = {
			code: Code.Unavailable,
			rawMessage: "The database is unavailable",
		};
		const request = { from: "positions", selection: { columns: ["id"] } };
		// Once more than the limit, to see that a connection which fails gives its place back
		for (let i = 0; i <= MAX_SUBSCRIPTIONS; i += 1) {
			await assert.rejects(query(request), unavailable);
			await assert.rejects(subscribe(request), unavailable);
		}
	});
});

interface Request {
	from: string;
	selection?: Selection;
}

function query(request: Request) {
	return Array.fromAsync(connector.client.query(request));
}

function subscribe(request: Request) {
	return Array.fromAsync(connector.client.subscribe(request));
}
