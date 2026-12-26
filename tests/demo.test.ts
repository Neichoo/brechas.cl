import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { assert, expect, onTestFinished, test } from "vitest";
import { projectPublicRegistry } from "../src/domain/publication";
import { loadRegistry } from "../src/registry/load";

const demo = new URL("./fixtures/demo.json", import.meta.url);

test("the demo publishes five fictional cases in editorial order, with only their public references", () => {
	const data = loadRegistry(demo);
	const view = projectPublicRegistry(data);
	expect(view.incidents.map(({ id, risk }) => [id, risk.level])).toEqual([
		["demo-acceso", "high"],
		["demo-respaldo", "undetermined"],
		["demo-pagos", "critical"],
		["demo-permisos", "medium"],
		["demo-envio", "low"],
	]);
	expect(view.incidents[0].organizationIds).toEqual([
		"demo-nubula",
		"demo-orbita",
	]);
	expect(view.incidents[1]).toMatchObject({
		figures: [],
		risk: { reasons: ["data_categories", "harm", "exposure"] },
	});
	expect(view.organizations).toHaveLength(4);
	expect(view.sources).toHaveLength(6);
	expect(JSON.stringify(view)).not.toMatch(/demo-pendiente|demo-interno/);
});

test("changing the shared report invalidates only the two decisions that depend on it", () => {
	const data = loadRegistry(demo);
	for (const source of data.sources) {
		if (source.id === "demo-informe") source.documentVersion++;
	}
	expect(projectPublicRegistry(data).incidents.map(({ id }) => id)).toEqual([
		"demo-respaldo",
		"demo-pagos",
		"demo-envio",
	]);
});

function emptySite() {
	const root = mkdtempSync(join(tmpdir(), "brechas-demo-test-"));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	for (const path of [
		"package.json",
		"astro.config.mjs",
		"tsconfig.json",
		"src",
		"docs/metodologia.md",
		"scripts/demo.ts",
		"tests/fixtures/demo.json",
	]) {
		cpSync(path, join(root, path), {
			recursive: true,
			filter: (file) => resolve(file) !== resolve("src/content"),
		});
	}
	mkdirSync(join(root, "node_modules"));
	for (const name of ["astro", "jsonc-parser"]) {
		symlinkSync(
			resolve("node_modules", name),
			join(root, "node_modules", name),
			"junction",
		);
	}
	mkdirSync(join(root, "src/content"));
	writeFileSync(
		join(root, "src/content/registry.json"),
		'{"organizations":[],"incidents":[],"sources":[]}',
	);
	cpSync(
		"tests/fixtures/public-probe.ts",
		join(root, "src/pages/public-probe.json.ts"),
	);
	return root;
}

function expectEmptyBuild(root: string) {
	const result = spawnSync(
		process.execPath,
		[resolve("node_modules/astro/bin/astro.mjs"), "build"],
		{
			cwd: root,
			encoding: "utf8",
		},
	);
	expect(result.status, result.stderr).toBe(0);
	const dist = join(root, "dist");
	expect(
		JSON.parse(readFileSync(join(dist, "public-probe.json"), "utf8")),
	).toEqual({
		organizations: [],
		incidents: [],
		sources: [],
	});
	const marker =
		/demo-|demo\.example|Caso ficticio|Núbula Ficticia|Órbita Ficticia|Red Ficticia|Tómbola Ficticia/;
	for (const entry of readdirSync(dist, {
		recursive: true,
		withFileTypes: true,
	})) {
		const file = join(entry.parentPath, entry.name);
		expect(entry.name).not.toMatch(marker);
		if (entry.isFile()) expect(readFileSync(file, "utf8")).not.toMatch(marker);
	}
}

test("the local demo serves only the public build and leaves cached ordinary builds empty", async () => {
	const root = emptySite();
	expectEmptyBuild(root);
	const child = spawn(process.execPath, ["scripts/demo.ts", "--port", "0"], {
		cwd: root,
		stdio: ["ignore", "pipe", "inherit"],
	});
	onTestFinished(() => {
		child.kill();
	});
	const closed = once(child, "close");
	const lines = createInterface({ input: child.stdout });
	let url: string | undefined;
	for await (const line of lines) {
		url = line.match(/datos ficticios.*(http:\/\/127\.0\.0\.1:\d+\/)/i)?.[1];
		if (url) break;
	}
	assert(url, "The demo should announce fictional data and its loopback URL");
	expect((await fetch(url)).status).toBe(200);
	const response = await fetch(new URL("public-probe.json", url));
	expect(await response.json()).toEqual(
		projectPublicRegistry(loadRegistry(demo)),
	);
	for (const path of [
		"src/content/registry.json",
		"src/pages/index.astro",
		"tests/fixtures/demo.json",
		"package.json",
	]) {
		expect((await fetch(new URL(path, url))).status).toBe(404);
	}
	child.kill("SIGINT");
	await closed;
	expectEmptyBuild(root);
}, 60_000);
