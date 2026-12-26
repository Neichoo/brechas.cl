import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, onTestFinished } from "vitest";
import type { Registry } from "../../src/domain/validation";

// Rebuild within one test's disposable site to exercise its Astro cache.
export function createAstroSite() {
	const root = mkdtempSync(join(tmpdir(), "brechas-pages-"));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	for (const path of [
		"astro.config.mjs",
		"package.json",
		"tsconfig.json",
		"docs/metodologia.md",
		"src",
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

	function build(registry: Registry) {
		writeFileSync(
			join(root, "src/content/registry.json"),
			JSON.stringify(registry),
		);
		const result = spawnSync(process.execPath, ["src/registry/build-site.ts"], {
			cwd: root,
			stdio: "ignore",
		});
		expect(result.status).toBe(0);
	}

	return { dist: join(root, "dist"), build };
}
