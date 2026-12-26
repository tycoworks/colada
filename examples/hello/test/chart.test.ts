// Builds the hello example with the colada command, and checks what its chart gives Kubernetes
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseAllDocuments } from "yaml";

const APP = "app.ts";
const SCHEMA = "schema.yaml";
// Folders of their own, since the other tests build into build/ at the same time
const HELLO = "build/hello";
const TEXT = "build/text";
const CHANGED = "build/changed";
const WRONG = "build/wrong";

const CONNECTOR = "../../packages/connector/dist/main.mjs";
const SERVICE_CHARTS = [
	"../../packages/worker/chart",
	"../../packages/connector/chart",
];

function build(app: string, dir: string) {
	execFileSync(
		"node_modules/.bin/colada",
		["build", app, dir, "--name", "hello"],
		{ stdio: "pipe" },
	);
}

// Writes the hello app with its database changed, and returns its file
function changedApp(dir: string, database: string): string {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, APP);
	writeFileSync(
		file,
		`import app from "../../app.ts";
export default { ...app, database: ${database} };
`,
	);
	return file;
}

// What Helm would install, with everything a deploy has to set
function manifests(dir: string, ...options: string[]): unknown[] {
	const chart = join(dir, "chart");
	const values = [
		"--set=worker.image=worker:1",
		"--set=worker.restate.cluster=restate",
		"--set=connector.image=connector:1",
		`--set-file=connector.schema=${SCHEMA}`,
		...options,
	];
	execFileSync("helm", ["lint", chart, ...values]);
	const yaml = execFileSync("helm", ["template", "hello", chart, ...values]);
	return parseAllDocuments(yaml.toString()).map((document) => {
		const manifest: unknown = document.toJS();
		return manifest;
	});
}

// What the connector gets for the database in app.ts, but for its password
const SETTINGS = {
	CONNECTOR_PORT: "50051",
	SCHEMA_PATH: "/etc/colada/schema.yaml",
	DATABASE_HOST: "materialize",
	DATABASE_PORT: "6875",
	DATABASE_USER: "materialize",
	DATABASE_NAME: "materialize",
	DATABASE_MAX_QUERIES: "10",
	DATABASE_MAX_SUBSCRIPTIONS: "1000",
	DATABASE_CONNECTION_TIMEOUT_MS: "10000",
};

// The connector's Deployment, with its settings as Kubernetes has them
function connector(settings: typeof SETTINGS) {
	const env = Object.entries(settings).map(([name, value]) => ({
		name,
		value,
	}));
	const password = {
		name: "DATABASE_PASSWORD",
		valueFrom: {
			secretKeyRef: { name: "materialize-login", key: "password" },
		},
	};
	const container = {
		image: "connector:1",
		ports: [{ name: "grpc", containerPort: 50051 }],
		env: [...env, password],
		volumeMounts: [{ name: "schema", mountPath: "/etc/colada" }],
	};
	const volume = { name: "schema", configMap: { name: "hello-connector" } };
	return {
		kind: "Deployment",
		metadata: { name: "hello-connector" },
		spec: {
			template: { spec: { containers: [container], volumes: [volume] } },
		},
	};
}

await test("each service's chart stands on its own", () => {
	execFileSync("helm", ["lint", "--strict", ...SERVICE_CHARTS]);
});

await test("the chart runs a connector on the app's database and views", () => {
	build(APP, HELLO);
	assert.partialDeepStrictEqual(manifests(HELLO), [
		{
			kind: "ConfigMap",
			metadata: { name: "hello-connector" },
			data: { [SCHEMA]: readFileSync(SCHEMA, "utf8") },
		},
		{
			kind: "Service",
			metadata: { name: "hello-connector" },
			spec: { ports: [{ port: 50051, targetPort: "grpc" }] },
		},
		connector(SETTINGS),
		{ kind: "RestateDeployment", metadata: { name: "hello" } },
	]);
});

await test("a deploy can change the app's settings", () => {
	const changes = { host: "materialize.example.com", maxSubscriptions: 1e6 };
	assert.partialDeepStrictEqual(
		manifests(
			HELLO,
			`--set-json=connector.database=${JSON.stringify(changes)}`,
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

await test(
	"the settings the chart gives are all that the connector needs",
	{ timeout: 10_000 },
	async () => {
		const { PATH } = process.env;
		const settings = {
			...SETTINGS,
			// Any free port, since another program may have the chart's
			CONNECTOR_PORT: "0",
			// The file that the chart mounts
			SCHEMA_PATH: SCHEMA,
		};
		const running = spawn("node", [CONNECTOR], {
			env: { PATH, ...settings, DATABASE_PASSWORD: "" },
			stdio: ["ignore", "pipe", "inherit"],
		});
		const output: unknown[] = await once(running.stdout, "data");
		assert.match(output.join(), /"msg":"Listening"/);
		running.kill();
	},
);

await test("a setting that looks like a number stays text", () => {
	const user = "1_000";
	build(changedApp(TEXT, `{ ...app.database, user: "${user}" }`), TEXT);
	assert.partialDeepStrictEqual(manifests(TEXT), [
		connector({ ...SETTINGS, DATABASE_USER: user }),
	]);
});

await test("an app that drops its database loses its connector", () => {
	build(APP, CHANGED);
	build(changedApp(CHANGED, "undefined"), CHANGED);
	const [worker, ...others] = manifests(CHANGED);
	assert.partialDeepStrictEqual(worker, { kind: "RestateDeployment" });
	assert.deepEqual(others, []);
});

await test("a setting that's wrong stops the build, and a password is one", () => {
	const app = changedApp(
		WRONG,
		`{ ...app.database, port: "6875", password: "secret" }`,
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
