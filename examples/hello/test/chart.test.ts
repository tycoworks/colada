// Builds the hello example with the colada command, and checks what its chart gives Kubernetes
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseAllDocuments, stringify } from "yaml";
import colada from "../../../packages/colada/package.json" with { type: "json" };

const APP = "app.ts";
const APP_WITH_WORKER = "test/worker.ts";
const APP_WITH_TRADES = "test/trades.ts";
// Folders of their own, since the other tests build into build/ at the same time
const HELLO = "build/hello";
const TEXT = "build/text";
const CHANGED = "build/changed";
const VIEWS = "build/views";
const TRADES = "build/trades";
const WRONG = "build/wrong";
const SCHEMA_FILE = join(HELLO, "schema.yaml");

const CONNECTOR = "../../packages/connector/dist/main.mjs";
const GATEWAY = "../../packages/gateway/dist/main.mjs";
const SERVICE_CHARTS = [
	"../../packages/worker/chart",
	"../../packages/connector/chart",
	"../../packages/gateway/chart",
];
const CHARTS = "build/charts";
const CHART = join(CHARTS, `colada-${colada.version}.tgz`);

// Packages colada's chart as a release does
execFileSync("helm", [
	"package",
	"../../packages/colada/chart",
	"--dependency-update",
	`--version=${colada.version}`,
	`--destination=${CHARTS}`,
]);

function build(app: string, dir: string) {
	execFileSync(
		"node_modules/.bin/colada",
		["build", app, dir, "--name", "hello"],
		{ stdio: "pipe" },
	);
}

// Writes the hello app with changes, and returns its file
function changedApp(dir: string, changes: string): string {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, APP);
	writeFileSync(
		file,
		`import * as pg from "drizzle-orm/pg-core";
import app from "../../app.ts";
export default { ...app, ${changes} };
`,
	);
	return file;
}

// What Helm would install, with everything a deploy has to set
function manifests(dir: string, ...options: string[]): unknown[] {
	const values = [
		`--values=${join(dir, "values.yaml")}`,
		"--set=worker.image=worker:1",
		"--set=worker.restate.cluster=restate",
		...options,
	];
	execFileSync("helm", ["lint", CHART, ...values]);
	const yaml = execFileSync("helm", ["template", "hello", CHART, ...values]);
	return parseAllDocuments(yaml.toString()).map((document) => {
		const manifest: unknown = document.toJS();
		return manifest;
	});
}

// The schema.yaml in the chart for the view in views.ts
const SCHEMA = stringify({
	enums: {},
	sources: {
		greetings: {
			primary_key: "id",
			columns: { id: "int4", message: "text" },
			foreign_keys: {},
		},
	},
	api: {
		greetings: { source: "greetings", serve: ["query", "subscription"] },
	},
});

// What the connector gets for the database in app.ts, but for its password
const SETTINGS = {
	CONNECTOR_PORT: "50051",
	DATABASE_HOST: "materialize",
	DATABASE_PORT: "6875",
	DATABASE_USER: "materialize",
	DATABASE_NAME: "materialize",
	DATABASE_MAX_QUERIES: "10",
	DATABASE_MAX_SUBSCRIPTIONS: "1000",
	DATABASE_CONNECTION_TIMEOUT_MS: "10000",
};

// What the gateway gets
const GATEWAY_SETTINGS = {
	GATEWAY_PORT: "4000",
	CONNECTOR_URL: "http://hello-connector:50051",
	SCHEMA_PATH: "/etc/colada/schema.yaml",
};

// A container's settings as Kubernetes has them
function toEnv(settings: Record<string, string>) {
	return Object.entries(settings).map(([name, value]) => ({ name, value }));
}

function deployment(name: string, pod: object) {
	return {
		kind: "Deployment",
		metadata: { name },
		spec: { template: { spec: pod } },
	};
}

const GATEWAY_DEPLOYMENT = deployment("hello-gateway", {
	containers: [
		{
			image: `ghcr.io/tycoworks/colada-gateway:${colada.version}`,
			ports: [{ name: "http", containerPort: 4000 }],
			readinessProbe: { httpGet: { path: "/ready", port: "http" } },
			livenessProbe: { httpGet: { path: "/healthcheck", port: "http" } },
			env: toEnv(GATEWAY_SETTINGS),
			volumeMounts: [{ name: "schema", mountPath: "/etc/colada" }],
		},
	],
	volumes: [{ name: "schema", configMap: { name: "hello-gateway" } }],
});

// The connector's Deployment, with the settings it gets
function connector(settings: typeof SETTINGS) {
	const password = {
		name: "DATABASE_PASSWORD",
		valueFrom: {
			secretKeyRef: { name: "materialize-login", key: "password" },
		},
	};
	const container = {
		image: `ghcr.io/tycoworks/colada-connector:${colada.version}`,
		ports: [{ name: "grpc", containerPort: 50051 }],
		readinessProbe: { grpc: { port: 50051 } },
		livenessProbe: { grpc: { port: 50051, service: "liveness" } },
		env: [...toEnv(settings), password],
	};
	return deployment("hello-connector", { containers: [container] });
}

await test("each service's chart stands on its own", () => {
	execFileSync("helm", ["lint", "--strict", ...SERVICE_CHARTS]);
});

await test("the chart runs a connector on the app's database, and a gateway that serves its views", () => {
	build(APP, HELLO);
	const installed = manifests(HELLO);
	assert.partialDeepStrictEqual(installed, [
		{
			kind: "ConfigMap",
			metadata: { name: "hello-gateway" },
			data: { "schema.yaml": SCHEMA },
		},
		{
			kind: "Service",
			metadata: { name: "hello-connector" },
			spec: { ports: [{ port: 50051, targetPort: "grpc" }] },
		},
		{
			kind: "Service",
			metadata: { name: "hello-gateway" },
			spec: { ports: [{ port: 4000, targetPort: "http" }] },
		},
		connector(SETTINGS),
		GATEWAY_DEPLOYMENT,
	]);
	// No worker, since the app has no mutations
	assert.equal(installed.length, 5);
});

await test("a deploy can change the app's settings", () => {
	assert.partialDeepStrictEqual(
		manifests(
			HELLO,
			'--set-json=connector.database.host="materialize.example.com"',
			"--set-json=connector.database.maxSubscriptions=1000000",
		),
		[
			connector({
				...SETTINGS,
				DATABASE_HOST: "materialize.example.com",
				DATABASE_MAX_SUBSCRIPTIONS: "1000000",
			}),
		],
	);
});

writeFileSync(SCHEMA_FILE, SCHEMA);
// Each service and the chart's settings for it. The port is any free one, since another program may have the chart's,
// and the rest is what the cluster would add.
const SERVICES: [string, string, object][] = [
	[
		"connector",
		CONNECTOR,
		{ ...SETTINGS, CONNECTOR_PORT: "0", DATABASE_PASSWORD: "" },
	],
	[
		"gateway",
		GATEWAY,
		{ ...GATEWAY_SETTINGS, GATEWAY_PORT: "0", SCHEMA_PATH: SCHEMA_FILE },
	],
];

for (const [service, main, settings] of SERVICES) {
	await test(
		`the settings the chart gives are all that the ${service} needs`,
		{ timeout: 10_000 },
		async () => {
			const { PATH } = process.env;
			const running = spawn("node", [main], {
				env: { PATH, ...settings },
				stdio: ["ignore", "pipe", "inherit"],
			});
			const output: unknown[] = await once(running.stdout, "data");
			assert.match(output.join(), /"msg":"Listening"/);
			running.kill();
		},
	);
}

await test("a setting that looks like a number stays text", () => {
	const user = "1_000";
	const changes = `database: { ...app.database, user: "${user}" }`;
	build(changedApp(TEXT, changes), TEXT);
	assert.partialDeepStrictEqual(manifests(TEXT), [
		connector({ ...SETTINGS, DATABASE_USER: user }),
	]);
});

await test("an app that drops its database loses its connector and gateway", () => {
	build(APP_WITH_WORKER, CHANGED);
	build(changedApp(CHANGED, "port: 9080, database: undefined"), CHANGED);
	const [worker, ...others] = manifests(CHANGED);
	assert.partialDeepStrictEqual(worker, {
		...deployment("hello", {
			containers: [
				{
					readinessProbe: { tcpSocket: { port: "restate" } },
					livenessProbe: { httpGet: { path: "/", port: "health" } },
					env: toEnv({ PORT: "9080", HEALTH_PORT: "8081" }),
				},
			],
		}),
		kind: "RestateDeployment",
	});
	assert.deepEqual(others, []);
});

await test("a setting that's wrong stops the build, and a password is one", () => {
	const app = changedApp(
		WRONG,
		`database: { ...app.database, port: "6875", password: "secret" }`,
	);
	assert.throws(
		() => {
			build(app, WRONG);
		},
		(error: Error) => {
			assert.match(error.message, /at default\.database\.port/);
			assert.match(error.message, /Unrecognized key: "password"/);
			return true;
		},
	);
});

await test("each column has its name in the database, and its type's name in Postgres's catalog", () => {
	const app = changedApp(
		VIEWS,
		`queries: { every_type: pg.pgView("types", {
			id: pg.uuid().primaryKey(),
			instrumentId: pg.integer("instrument_id"),
			smallint: pg.smallint(),
			bigint: pg.bigint({ mode: "number" }),
			real: pg.real(),
			double: pg.doublePrecision(),
			numeric: pg.numeric({ precision: 10, scale: 2 }),
			char: pg.char({ length: 3 }),
			varchar: pg.varchar({ length: 9 }),
			boolean: pg.boolean(),
			timestamp: pg.timestamp({ precision: 3 }),
			timestamptz: pg.timestamp({ precision: 3, withTimezone: true }),
			jsonb: pg.jsonb(),
		}).existing() }, subscriptions: {}`,
	);
	build(app, VIEWS);
	const schema = stringify({
		enums: {},
		sources: {
			types: {
				primary_key: "id",
				columns: {
					id: "uuid",
					instrument_id: "int4",
					smallint: "int2",
					bigint: "int8",
					real: "float4",
					double: "float8",
					numeric: "numeric",
					char: "bpchar",
					varchar: "varchar",
					boolean: "bool",
					timestamp: "timestamp",
					timestamptz: "timestamptz",
					jsonb: "jsonb",
				},
				foreign_keys: {},
			},
		},
		api: { every_type: { source: "types", serve: ["query"] } },
	});
	assert.partialDeepStrictEqual(manifests(VIEWS), [
		{ kind: "ConfigMap", data: { "schema.yaml": schema } },
	]);
});

await test("the chart holds the views' enums, and the columns they reference", () => {
	build(APP_WITH_TRADES, TRADES);
	const schema = stringify({
		enums: { trade_status: ["Submitted", "Booked"] },
		sources: {
			positions: {
				primary_key: "instrument_id",
				columns: { instrument_id: "int4", symbol: "text" },
				foreign_keys: {},
			},
			trades: {
				primary_key: "id",
				columns: { id: "text", instrument_id: "int4", status: "trade_status" },
				foreign_keys: {
					instrument_id: { source: "positions", column: "instrument_id" },
				},
			},
			limits: {
				primary_key: "id",
				columns: { id: "int4", symbol: "text" },
				foreign_keys: { symbol: { source: "positions", column: "symbol" } },
			},
		},
		api: {
			positions: { source: "positions", serve: ["query"] },
			trades: { source: "trades", serve: ["query"] },
			limits: { source: "limits", serve: ["query"] },
		},
	});
	assert.partialDeepStrictEqual(manifests(TRADES), [
		{ kind: "ConfigMap", data: { "schema.yaml": schema } },
	]);
});

const ID = "id: pg.integer().primaryKey()";

// What's wrong with an app's views, the changes that make it so, and what the build says
const MISTAKES: [string, string, RegExp][] = [
	[
		"a view with no key",
		'queries: { trades: pg.pgView("trades", { id: pg.integer() }).existing() }',
		/View 'trades' needs one column marked with \.primaryKey\(\)/,
	],
	[
		"a view with two keys",
		`queries: { trades: pg.pgView("trades", { ${ID}, side: pg.text().primaryKey() }).existing() }`,
		/View 'trades' needs one column marked with \.primaryKey\(\)/,
	],
	[
		"a type the gateway doesn't know",
		`queries: { trades: pg.pgView("trades", { ${ID}, tags: pg.text().array() }).existing() }`,
		/Column 'tags' of source 'trades' has unknown type 'text\[\]'/,
	],
	[
		"a reference to a column that isn't a key or unique",
		`queries: { replies: pg.pgView("replies", { ${ID}, greeting: pg.text().references(() => app.queries.greetings.message) }).existing() }`,
		/Column 'greeting' of view 'replies' references 'message' of 'greetings', which needs \.primaryKey\(\) or \.unique\(\)/,
	],
	[
		"something that isn't a view",
		'queries: { trades: "trades" }',
		/at default\.queries\.trades/,
	],
	[
		"a database without views",
		"queries: {}, subscriptions: {}",
		/Expected at least one name\s+→ at api/,
	],
];

for (const [mistake, changes, message] of MISTAKES) {
	await test(`${mistake} stops the build`, () => {
		const app = changedApp(WRONG, changes);
		assert.throws(() => {
			build(app, WRONG);
		}, message);
	});
}
