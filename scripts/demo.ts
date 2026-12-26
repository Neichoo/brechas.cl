import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
	options: { port: { type: "string", default: "4322" } },
});
const port = Number(values.port);
if (!/^\d{1,5}$/.test(values.port) || port > 65535) {
	throw new Error("El puerto debe ser un número entre 0 y 65535.");
}

const project = resolve(import.meta.dirname, "..");
const root = mkdtempSync(join(tmpdir(), "brechas-demo-"));
process.once("exit", () => {
	process.chdir(project);
	rmSync(root, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"]) {
	process.once(signal, () => process.exit(0));
}

for (const path of [
	"astro.config.mjs",
	"package.json",
	"tsconfig.json",
	"docs/metodologia.md",
	"src",
]) {
	cpSync(join(project, path), join(root, path), {
		recursive: true,
		filter: (file) => file !== join(project, "src/content"),
	});
}
if (existsSync(join(project, "public"))) {
	cpSync(join(project, "public"), join(root, "public"), { recursive: true });
}
cpSync(
	join(project, "tests/fixtures/demo.json"),
	join(root, "src/content/registry.json"),
);

// Link individual packages so Astro and Vite write caches only in this root.
mkdirSync(join(root, "node_modules"));
for (const name of ["astro", "jsonc-parser"]) {
	symlinkSync(
		join(project, "node_modules", name),
		join(root, "node_modules", name),
		"junction",
	);
}

// Serve the static output only. The development server could expose source files.
process.chdir(root);
process.env.ASTRO_TELEMETRY_DISABLED = "1";
const { build, preview } = await import("astro");
await build({ logLevel: "error" });
const server = await preview({
	logLevel: "error",
	server: { host: "127.0.0.1", port },
	vite: { preview: { strictPort: true } },
});
console.log(
	`Vista previa local con datos ficticios: http://127.0.0.1:${server.port}/`,
);
