import { spawnSync } from "node:child_process";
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
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { assert, expect, onTestFinished, test } from "vitest";
import { projectPublicRegistry } from "../src/domain/publication";
import { registrySchema } from "../src/domain/validation";
import IncidentPage from "../src/pages/brechas/[slug].astro";
import { loadRegistry } from "../src/registry/load";
import { assertPublicOutput } from "../src/registry/output";
import {
	incident,
	original,
	publicCopy,
	registry,
	syntheticAuthorization,
} from "./fixtures/registry";

const demo = new URL("./fixtures/demo.json", import.meta.url);
const container = await AstroContainer.create();

async function render(slug: string) {
	const data = loadRegistry(demo);
	data.incidents = data.incidents.filter(({ id }) => id === slug);
	const { incidents, organizations, sources } = projectPublicRegistry(data);
	const html = await container.renderToString(IncidentPage, {
		props: { incident: incidents[0], organizations, sources },
	});
	return { html, text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
}

test("the published version identifies all linked organizations and distinguishes uncertainty and advice", async () => {
	const { html, text } = await render("demo-acceso");
	expect(html).toContain('lang="es-CL"');
	expect(html).not.toMatch(/<(script|form)\b/i);
	expect(html).toMatch(
		/<h1\b[^>]*>\s*Caso ficticio: acceso a cuentas de Núbula en Órbita\s*<\/h1>/,
	);
	expect(text).toContain("Ficha publicada el 10 de febrero de 2026");
	expect(text).toContain(
		"terceros entraron sin autorización a cuentas de estudiantes",
	);
	expect(text).toContain("Núbula Ficticia Órbita Ficticia");
	expect(text).toContain(
		"Qué sigue sin aclararse La estimación mundial cuenta registros.",
	);
	expect(text).toContain(
		"Qué puedes hacer Revisa los datos de recuperación y cierra las sesiones que no reconozcas. Cambia tu contraseña y activa la verificación en dos pasos.",
	);
});

test("the inspector accepts a quoted public page title but rejects its omitted prefix on its own", async () => {
	const prefix = "Informe sintético";
	const current = {
		...incident,
		publicCopy: { ...publicCopy, title: `${prefix} "actualizado"` },
	};
	const pending = {
		...incident,
		id: "pending-case",
		publicCopy: { ...publicCopy, title: prefix },
	};
	const data = { ...registry, incidents: [current, pending] };
	const snapshot = {
		...data,
		incidents: [syntheticAuthorization(current, data), pending],
	};
	const { incidents, organizations, sources } = projectPublicRegistry(snapshot);
	const html = await container.renderToString(IncidentPage, {
		props: { incident: incidents[0], organizations, sources },
	});
	expect(html).toMatch(
		/<h1\b[^>]*>\s*Informe sintético &quot;actualizado&quot;\s*<\/h1>/,
	);
	const dist = mkdtempSync(join(tmpdir(), "brechas-title-"));
	onTestFinished(() => rmSync(dist, { recursive: true, force: true }));
	const path = join(dist, "index.html");
	writeFileSync(path, html);
	assertPublicOutput(snapshot, dist);
	writeFileSync(path, `${html}<p>${prefix}</p>`);
	expect(() => assertPublicOutput(snapshot, dist)).toThrow(
		/^Unsafe static output$/,
	);
});

test.each(["Comunicado oficial de O", "Datos de cuenta"])(
	"a retained citation and its category label do not republish a withdrawn title (case %#)",
	async (omitted) => {
		const title = `Comunicado oficial de O'Higgins & Región: "versión revisada"`;
		const data = registrySchema.parse({
			...registry,
			incidents: [
				{ ...incident, publicCopy },
				{
					...incident,
					publicCopy,
					id: "previous-case",
					evidence: incident.evidence.map((item) => ({
						...item,
						sourceId: "previous-notice",
					})),
				},
			],
			sources: [
				{ ...original, title },
				registry.sources[1],
				{
					...original,
					id: "previous-notice",
					title: omitted,
					url: "https://synthetic.test/previous",
				},
			],
		});
		const [current, withdrawn] = data.incidents.map((item) =>
			syntheticAuthorization(item, data),
		);
		data.incidents = [
			current,
			{
				...withdrawn,
				publicationDecision: {
					decision: "withdrawn",
					withdrawnBy: "synthetic-publisher",
					withdrawnOn: "2026-01-23",
					rationale: "Synthetic withdrawal.",
					revision: withdrawn.publicationDecision.revision,
				},
			},
		];
		const snapshot = registrySchema.parse(data);
		const { incidents, organizations, sources } =
			projectPublicRegistry(snapshot);
		const html = await container.renderToString(IncidentPage, {
			props: { incident: incidents[0], organizations, sources },
		});
		expect(html).toContain(
			`aria-label="Fuente 2: Comunicado oficial de O'Higgins &amp; Región: &quot;versión revisada&quot;"`,
		);
		expect(html).toContain("Datos de cuenta");
		const dist = mkdtempSync(join(tmpdir(), "brechas-citation-"));
		onTestFinished(() => rmSync(dist, { recursive: true, force: true }));
		const path = join(dist, "index.html");
		writeFileSync(path, html);
		assertPublicOutput(snapshot, dist);
		writeFileSync(path, `${html}<cite>${omitted}</cite>`);
		expect(() => assertPublicOutput(snapshot, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);

test("both verified facts and the assessed data categories point to the original report, not the secondary article", async () => {
	const { html, text } = await render("demo-acceso");
	expect(text).toContain("Verificado");
	expect(text).toContain(
		"Fuente original: Informe ficticio sobre dos incidentes en la plataforma educativa",
	);
	expect(html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ")).toContain(
		"plataforma educativa. Núbula Ficticia, 1 de febrero de 2026.",
	);
	expect(text).toContain(
		"Fuente secundaria: Nota ficticia sobre el alcance mundial del acceso a cuentas",
	);
	expect(text).toContain("Diario Ficticio, 4 de febrero de 2026");
	expect(html).toContain('href="https://demo.example/noticia"');
	const report = html.match(
		/<li\b[^>]*id="([^"]+)"[^>]*>(?:(?!<\/li>)[\s\S])*?href="https:\/\/demo.example\/informe"/,
	);
	assert(report);
	for (const claim of [
		"Brecha de datos personales",
		"Impacto en Chile",
		"Datos de cuenta",
		"Datos de contacto",
	]) {
		expect(html).toMatch(
			new RegExp(`${claim}(?:(?!</li>)[\\s\\S])*?href="#${report[1]}"`),
		);
	}
});

test("each figure keeps its unit, geography, precision and source without combining overlapping counts", async () => {
	const { text } = await render("demo-acceso");
	expect(text).toContain("12 personas Chile · Cifra confirmada Fuente 1");
	expect(text).toContain("1.500 registros Mundo · Estimación Fuente 1");
	expect(text).not.toMatch(/1\.?512/);
	const payments = await render("demo-pagos");
	expect(payments.text).toContain("80 personas Mundo · Estimación Fuente 1");
	expect(payments.text).toContain(
		"60 registros Uruguay · Cifra confirmada Fuente 1",
	);
});

test("the editorial risk explains the possible harm and exposure separately from verification", async () => {
	const { html, text } = await render("demo-acceso");
	expect(text).toContain("Evaluación editorial Riesgo alto");
	expect(text).toContain("Gravedad del daño previsible Considerable");
	expect(text).toContain("Exposición Confirmada");
	expect(text).toContain(
		"Podrían cambiar los datos de recuperación e impedirte entrar a tu cuenta.",
	);
	expect(html).toContain('href="/metodologia/"');
	const low = await render("demo-envio");
	expect(low.text).toContain("Riesgo bajo");
	expect(low.text).toContain("Exposición Contenida");
	expect(low.text).not.toContain("Qué sigue sin aclararse");
});

test("a verified incident can lack figures and a risk level; a request proves only the request", async () => {
	const { html, text } = await render("demo-respaldo");
	expect(text).toContain(
		"Red Ficticia de Bibliotecas y Centros de Lectura de los Archipiélagos Imaginarios",
	);
	expect(text).toContain("Verificado");
	expect(text).toContain("Riesgo indeterminado");
	expect(text).toContain("Qué datos personales se comprometieron");
	expect(text).toContain("Qué tan grave podría ser el daño");
	expect(text).toContain("Qué grado de exposición hubo");
	expect(text).toContain("No hay cifras disponibles");
	expect(text).not.toMatch(/Riesgo bajo|\b0 (personas|registros)/);
	expect(text).toContain(
		"Solicitud de antecedentes: Solicitud ficticia de antecedentes sobre el respaldo",
	);
	expect(text).toContain("no demuestra la brecha, su impacto ni una sanción");
	expect(html).toContain('href="https://demo.example/oficio"');
	expect(text).toContain("Impacto en Chile Fuente 1");
	expect(text).not.toContain("Fuente 2");
});

test("only current public incidents have static detail pages, even after a cached rebuild", () => {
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
	const dist = join(root, "dist");
	function build(input: ReturnType<typeof loadRegistry>) {
		writeFileSync(
			join(root, "src/content/registry.json"),
			JSON.stringify(input),
		);
		const result = spawnSync(process.execPath, ["src/registry/build-site.ts"], {
			cwd: root,
			stdio: "ignore",
		});
		expect(result.status).toBe(0);
		return readdirSync(dist, { recursive: true, encoding: "utf8" })
			.filter((file) => /^brechas[/\\][^/\\]+[/\\]index\.html$/.test(file))
			.map((file) => file.split(/[/\\]/)[1])
			.sort();
	}

	expect(build({ incidents: [], organizations: [], sources: [] })).toEqual([]);
	const data = loadRegistry(demo);
	const pages = build(data);
	expect(pages).toEqual([
		"demo-acceso",
		"demo-envio",
		"demo-pagos",
		"demo-permisos",
		"demo-respaldo",
	]);
	for (const slug of pages) {
		const html = readFileSync(
			join(dist, "brechas", slug, "index.html"),
			"utf8",
		);
		expect(html).not.toMatch(
			/demo-pendiente|demo-interno|editorialReview|privacyReview|publicationDecision|documentVersion|rationale|revision|[a-f0-9]{64}/,
		);
		if (slug !== "demo-acceso" && slug !== "demo-permisos") continue;
		const item = data.incidents.find(({ id }) => id === slug);
		assert(item?.publicCopy);
		expect(html).toContain(
			`<title>${item.publicCopy.title} | brechas.cl</title>`,
		);
		expect(html).toContain(
			`<meta name="description" content="${item.summary}"`,
		);

		// Both cite the report, but only the account breach involves Órbita and the article.
		const organizations = html.match(
			/Organizaciones vinculadas([\s\S]*?)<\/ul>/,
		);
		assert(organizations);
		expect(
			organizations[1]
				.replace(/<[^>]+>/g, " ")
				.trim()
				.replace(/\s+/g, " "),
		).toBe(
			slug === "demo-acceso"
				? "Núbula Ficticia Órbita Ficticia"
				: "Núbula Ficticia",
		);
		const citations = [
			...html.matchAll(/href="https:\/\/demo\.example\/([^"]+)"/g),
		];
		expect(citations.map(([, path]) => path).sort()).toEqual(
			slug === "demo-acceso" ? ["informe", "noticia"] : ["informe"],
		);
	}
	const report = data.sources.find(({ id }) => id === "demo-informe");
	assert(report);
	report.documentVersion++;
	const backup = data.incidents.find(({ id }) => id === "demo-respaldo");
	assert(backup?.publicationDecision?.decision === "authorized");
	backup.publicationDecision = {
		decision: "withdrawn",
		withdrawnBy: "demo-interno-publicacion",
		withdrawnOn: "2026-02-12",
		rationale: "Synthetic withdrawal.",
		revision: backup.publicationDecision.revision,
	};
	expect(build(data)).toEqual(["demo-envio", "demo-pagos"]);
}, 60_000);
