// Builds the hello example with the colada command, and checks what the chart then gives Kubernetes
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parseAllDocuments, stringify } from "yaml";
import colada from "../package.json" with { type: "json" };

const COMMAND = resolve("dist/cli/index.mjs");
const APP = "../../examples/hello/app.ts";
const CONFIG = "../../examples/hello/colada.config.ts";
const APP_WITH_TRADES = "test/trades.ts";
// The folder in each of these that the build writes to
const BUILT = ".colada";
const DROPPED = "build/dropped";
const HELLO = "build/hello";
const TEXT = "build/text";
const NO_DATABASE = "build/no-database";
const NO_FUNCTIONS = "build/no-functions";
const ONLY_TRIGGERS = "build/only-triggers";
const PORTS = "build/ports";
const VIEWS = "build/views";
const TRADES = "build/trades";
const WRONG = "build/wrong";
const WRONG_TYPES = "build/wrong-types";

const SERVICE_CHARTS = [
	"../worker/chart",
	"../connector/chart",
	"../gateway/chart",
];
const CHARTS = "build/charts";
const CHART = join(CHARTS, `colada-${colada.version}.tgz`);

// Packages colada's chart as a release does
execFileSync("helm", [
	"package",
	"chart",
	"--dependency-update",
	`--version=${colada.version}`,
	`--destination=${CHARTS}`,
]);

// Runs the command from a folder
function build(dir: string, { app = APP, config = CONFIG } = {}) {
	mkdirSync(dir, { recursive: true });
	const args = [resolve(app), "--config", resolve(config)];
	execFileSync("node", [COMMAND, "build", ...args], {
		cwd: dir,
		stdio: "pipe",
	});
}

// Checks that a build prints what TypeScript says, with no stack trace, and writes nothing
function stopsOnTypes(
	files: { app?: string; config?: string },
	messages: RegExp[],
): void {
	const dir = join(WRONG_TYPES, BUILT);
	// An earlier run could have left it
	rmSync(dir, { recursive: true, force: true });
	assert.throws(
		() => {
			build(WRONG_TYPES, files);
		},
		(error: Error) => {
			for (const message of messages) {
				assert.match(error.message, message);
			}
			const stackTrace = /^ +at /m;
			assert.doesNotMatch(error.message, stackTrace);
			return true;
		},
	);
	assert.equal(existsSync(dir), false);
	const tsconfigs = readdirSync(".").filter((file) =>
		file.startsWith("tsconfig"),
	);
	assert.deepEqual(tsconfigs, ["tsconfig.json"]);
}

// Writes the hello app with changes to its API, and with other triggers if they're given, and returns its file
function changedApp(
	dir: string,
	changes: string,
	triggers = "original.triggers",
): string {
	const api = `{ ...original.api, ${changes} }`;
	return changed(dir, "app.ts", APP, `api: ${api}, triggers: ${triggers}`);
}

// Writes the hello app's config with changes, and returns its file
function changedConfig(dir: string, changes: string): string {
	return changed(dir, "colada.config.ts", CONFIG, changes);
}

function changed(
	dir: string,
	name: string,
	original: string,
	changes: string,
): string {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, name);
	writeFileSync(
		file,
		`import * as pg from "drizzle-orm/pg-core";
import original from "../../${original}";
export default { ...original, ${changes} };
`,
	);
	return file;
}

// What each install says about the worker, which isn't in the app
const WORKER_SETTINGS = [
	"--set=worker.image=worker:1",
	"--set=worker.restate.cluster=restate",
];

// What Helm would install
function manifests(dir: string, ...options: string[]): unknown[] {
	const values = [
		`--values=${join(dir, BUILT, "values.yaml")}`,
		...WORKER_SETTINGS,
		...options,
	];
	execFileSync("helm", ["lint", CHART, ...values]);
	const yaml = execFileSync("helm", ["template", "hello", CHART, ...values]);
	return parseAllDocuments(yaml.toString()).map((document) => {
		const manifest: unknown = document.toJS();
		return manifest;
	});
}

// The schema.yaml in the chart for the app's view
const SCHEMA = stringify({
	enums: { language: ["en", "fr"] },
	sources: {
		greetings: {
			primary_key: "id",
			columns: { id: "int4", message: "text", language: "language" },
			foreign_keys: {},
		},
	},
	api: {
		greetings: { source: "greetings", serve: ["query", "subscription"] },
	},
});

// What the connector gets for the database, but for its password
const SETTINGS = {
	PORT: "50051",
	METRICS_PORT: "9464",
	LOG_LEVEL: "info",
	OTEL_SERVICE_NAME: "hello-connector",
	OTEL_EXPORTER_OTLP_ENDPOINT: "",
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
	PORT: "4000",
	METRICS_PORT: "9464",
	UI: "true",
	LOG_LEVEL: "info",
	OTEL_SERVICE_NAME: "hello-gateway",
	OTEL_EXPORTER_OTLP_ENDPOINT: "",
	CONNECTOR_URL: "http://hello-connector:50051",
	SCHEMA_PATH: "/etc/colada/schema.yaml",
};

// The port each service has for its metrics, and what tells Prometheus about it
const METRICS = { name: "metrics", containerPort: 9464 };
const SCRAPED = {
	"prometheus.io/scrape": "true",
	"prometheus.io/port": "9464",
};

// A container's settings as Kubernetes has them
function toEnv(settings: Record<string, string>) {
	return Object.entries(settings).map(([name, value]) => ({ name, value }));
}

function deployment(name: string, pod: object) {
	return {
		kind: "Deployment",
		metadata: { name },
		spec: { template: { metadata: { annotations: SCRAPED }, spec: pod } },
	};
}

const GATEWAY_DEPLOYMENT = deployment("hello-gateway", {
	containers: [
		{
			image: `ghcr.io/tycoworks/colada-gateway:${colada.version}`,
			ports: [{ name: "http", containerPort: 4000 }, METRICS],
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
		ports: [{ name: "grpc", containerPort: 50051 }, METRICS],
		readinessProbe: { grpc: { port: 50051 } },
		livenessProbe: { grpc: { port: 50051, service: "liveness" } },
		env: [...toEnv(settings), password],
	};
	return deployment("hello-connector", { containers: [container] });
}

// The worker's, which Restate's operator makes into a Deployment, with how often its triggers get heartbeats
const worker = (heartbeatMs: string) => ({
	kind: "RestateDeployment",
	metadata: { name: "hello" },
	spec: {
		restate: { register: { cluster: "restate" } },
		template: {
			metadata: { annotations: SCRAPED },
			spec: {
				containers: [
					{
						image: "worker:1",
						ports: [{ name: "engine", containerPort: 9080 }, METRICS],
						readinessProbe: { tcpSocket: { port: "engine" } },
						livenessProbe: { httpGet: { path: "/metrics", port: "metrics" } },
						env: toEnv({
							PORT: "9080",
							METRICS_PORT: "9464",
							ENGINE_URL: "http://restate.restate:8080",
							RETENTION_DAYS: "30",
							HANDLER_TIMEOUT_MS: "600000",
							HEARTBEAT_MS: heartbeatMs,
							OTEL_SERVICE_NAME: "hello-worker",
							OTEL_EXPORTER_OTLP_ENDPOINT: "",
							CONNECTOR_URL: "http://hello-connector:50051",
							LOG_LEVEL: "info",
							RESTATE_LOGGING: "info",
						}),
					},
				],
			},
		},
	},
});

await test("each service's chart stands on its own", () => {
	execFileSync("helm", ["lint", "--strict", ...SERVICE_CHARTS]);
});

await test("the chart runs a connector on the app's database, a gateway that serves its views, and a worker", () => {
	build(HELLO);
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
		worker("60000"),
	]);
	assert.equal(installed.length, 6);
});

await test("the chart runs only what an app needs", () => {
	const noViews = "queries: {}, subscriptions: {}";
	build(ONLY_TRIGGERS, {
		app: changedApp(ONLY_TRIGGERS, `${noViews}, functions: {}`),
	});
	assert.partialDeepStrictEqual(manifests(ONLY_TRIGGERS), [
		connector(SETTINGS),
		worker("60000"),
	]);
	// Those two, and the connector's Service
	assert.equal(manifests(ONLY_TRIGGERS).length, 3);

	build(NO_DATABASE, {
		app: changedApp(NO_DATABASE, noViews, "{}"),
		config: changedConfig(
			NO_DATABASE,
			"database: undefined, gateway: undefined, triggers: undefined",
		),
	});
	assert.partialDeepStrictEqual(manifests(NO_DATABASE), [worker("0")]);
	assert.equal(manifests(NO_DATABASE).length, 1);

	build(NO_FUNCTIONS, {
		app: changedApp(
			NO_FUNCTIONS,
			"queries: undefined, functions: undefined",
			"undefined",
		),
		config: changedConfig(NO_FUNCTIONS, "engine: undefined"),
	});
	// All but the worker's one
	assert.equal(manifests(NO_FUNCTIONS).length, 5);
});

await test("an app that stops needing a worker loses its old one's files", () => {
	build(DROPPED);
	const app = changedApp(DROPPED, "functions: undefined", "undefined");
	build(DROPPED, { app });
	assert.deepEqual(readdirSync(join(DROPPED, BUILT)), ["values.yaml"]);
});

await test("the config has what the app needs", () => {
	const missing = {
		database: /Queries and subscriptions need a database/,
		engine: /Functions and triggers need an engine/,
		gateway: /Queries and subscriptions need a gateway/,
		triggers: /Triggers need heartbeats/,
	};
	for (const [part, message] of Object.entries(missing)) {
		const config = changedConfig(WRONG, `${part}: undefined`);
		assert.throws(() => {
			build(WRONG, { config });
		}, message);
	}
});

await test("triggers with no database stop the build", () => {
	const app = changedApp(WRONG, "queries: {}, subscriptions: {}");
	const config = changedConfig(WRONG, "database: undefined");
	assert.throws(() => {
		build(WRONG, { app, config });
	}, /Triggers need a database/);
});

await test("each service listens on its own port, and finds the connector on its", () => {
	const ports =
		"engine: { ...original.engine, port: 1111 }, gateway: { ...original.gateway, port: 2222 }";
	build(PORTS, { config: changedConfig(PORTS, ports) });
	const url = "http://hello-connector:3333";
	const service = (name: string, port: number) => ({
		kind: "Service",
		metadata: { name },
		spec: { ports: [{ port }] },
	});
	const workload = (
		name: string,
		containerPort: number,
		settings: Record<string, string>,
	) => ({
		metadata: { name },
		spec: {
			template: {
				spec: {
					containers: [{ ports: [{ containerPort }], env: toEnv(settings) }],
				},
			},
		},
	});
	assert.partialDeepStrictEqual(
		manifests(PORTS, "--set=global.connectorPort=3333"),
		[
			service("hello-connector", 3333),
			service("hello-gateway", 2222),
			workload("hello-connector", 3333, { PORT: "3333" }),
			workload("hello-gateway", 2222, {
				PORT: "2222",
				CONNECTOR_URL: url,
			}),
			workload("hello", 1111, { PORT: "1111", CONNECTOR_URL: url }),
		],
	);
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

await test("a setting that looks like a number stays text", () => {
	const user = "1_000";
	const changes = `database: { ...original.database, user: "${user}" }`;
	build(TEXT, { config: changedConfig(TEXT, changes) });
	assert.partialDeepStrictEqual(manifests(TEXT), [
		connector({ ...SETTINGS, DATABASE_USER: user }),
	]);
});

await test("a setting that's wrong stops the build, and a password is one", () => {
	const config = changedConfig(
		WRONG,
		`database: { ...original.database, port: "6875", password: "secret" },
engine: { ...original.engine, handlerTimeoutMs: 0 },
triggers: { heartbeatMs: 0 }`,
	);
	assert.throws(
		() => {
			build(WRONG, { config });
		},
		(error: Error) => {
			assert.match(error.message, /at default\.database\.port/);
			assert.match(error.message, /Unrecognized key: "password"/);
			assert.match(error.message, /at default\.engine\.handlerTimeoutMs/);
			assert.match(error.message, /at default\.triggers\.heartbeatMs/);
			return true;
		},
	);
});

await test("a view without .existing() doesn't compile, so nothing is built", () => {
	const app = join(WRONG_TYPES, "app.ts");
	mkdirSync(WRONG_TYPES, { recursive: true });
	writeFileSync(
		app,
		`import { app } from "@tycoworks/colada";
import * as pg from "drizzle-orm/pg-core";
const trades = pg.pgView("trades", { id: pg.integer().primaryKey() });
export default app({ name: "wrong", api: { queries: { trades } } });
`,
	);
	stopsOnTypes({ app }, [/app\.ts\(4,/, /ManualViewBuilder/]);
});

await test("a type mistake in the config stops the build", () => {
	const config = join(WRONG_TYPES, "colada.config.ts");
	mkdirSync(WRONG_TYPES, { recursive: true });
	writeFileSync(
		config,
		`import { config } from "@tycoworks/colada";
export default config({ gateway: { port: "4000", ui: true } });
`,
	);
	stopsOnTypes({ config }, [
		/colada\.config\.ts\(2,/,
		/Type 'string' is not assignable to type 'number'/,
	]);
});

await test("each column has its name in the database, and its type's name in Postgres's catalog", () => {
	const app = changedApp(
		VIEWS,
		`queries: { every_type: pg.pgView("types", {
			id: pg.uuid("type_id").primaryKey(),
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
	build(VIEWS, { app });
	const schema = stringify({
		enums: {},
		sources: {
			types: {
				primary_key: "type_id",
				columns: {
					type_id: "uuid",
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

await test("the chart holds the views' schemas and enums, and the columns they reference", () => {
	build(TRADES, { app: APP_WITH_TRADES });
	const schema = stringify({
		enums: { trade_status: ["Submitted", "Booked"] },
		sources: {
			positions: {
				schema: "risk",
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
				foreign_keys: {
					symbol: { source: "positions", column: "symbol" },
				},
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

// What's wrong with an app's API, the changes that make it so, and what the build says
const MISTAKES: [string, string, RegExp][] = [
	[
		"a query of a view with no key",
		`queries: { items: pg.pgView("trades", { id: pg.integer() }).existing() }`,
		/The query 'items' needs 'trades' to have a key\. Mark each column of the key with \.primaryKey\(\)/,
	],
	[
		"a subscription to a view with no key",
		`subscriptions: { items: pg.pgView("trades", { id: pg.integer() }).existing() }`,
		/The subscription 'items' needs 'trades' to have a key/,
	],
	[
		"a view with a key of two columns",
		`queries: { trades: pg.pgView("trades", { ${ID}, side: pg.text().primaryKey() }).existing() }`,
		/View 'trades' needs one column marked with \.primaryKey\(\)/,
	],
	[
		"two views with one name, in different schemas",
		`queries: {
			trades: pg.pgView("trades", { ${ID} }).existing(),
			risks: pg.pgSchema("risk").view("trades", { ${ID} }).existing(),
		}`,
		/Two views are called 'trades'/,
	],
	[
		"a type the gateway doesn't know",
		`queries: { trades: pg.pgView("trades", { ${ID}, tags: pg.text().array() }).existing() }`,
		/Column 'tags' of source 'trades' has unknown type 'text\[\]'/,
	],
	[
		"a reference to a column that isn't a key or unique",
		`queries: { replies: pg.pgView("replies", {
			${ID},
			greeting: pg.text().references(() => pg.pgView("greetings", { ${ID}, message: pg.text() }).existing().message),
		}).existing() }`,
		/Column 'greeting' of view 'replies' references 'message' of 'greetings', which needs \.primaryKey\(\) or \.unique\(\)/,
	],
	[
		"one name for two views",
		`queries: { items: pg.pgView("positions", { ${ID} }).existing() },
		subscriptions: { items: pg.pgView("trades", { ${ID} }).existing() }`,
		/'items' is one view in queries and another in subscriptions/,
	],
	[
		"a function's name with a dash",
		`functions: { "book-trade": { handler: () => undefined } }`,
		/The name 'book-trade' can't be used/,
	],
];

for (const [mistake, changes, message] of MISTAKES) {
	await test(`${mistake} stops the build`, () => {
		const app = changedApp(WRONG, changes);
		assert.throws(() => {
			build(WRONG, { app });
		}, message);
	});
}

await test("a trigger on a view with no key stops the build", () => {
	const triggers = `{ logTrades: {
		view: pg.pgView("trades", { id: pg.integer() }).existing(),
		handler: () => undefined,
		onResync: () => undefined,
	} }`;
	const app = changedApp(WRONG, "", triggers);
	assert.throws(() => {
		build(WRONG, { app });
	}, /The trigger 'logTrades' needs 'trades' to have a key/);
});

await test("an app's name with a dash stops the build", () => {
	const app = changed(WRONG, "app.ts", APP, `name: "my-app"`);
	assert.throws(() => {
		build(WRONG, { app });
	}, /The name 'my-app' can't be used/);
});
