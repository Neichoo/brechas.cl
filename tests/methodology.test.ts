import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import methodology from "../docs/metodologia.md?raw";
import { assessRisk } from "../src/domain/risk";
import Methodology from "../src/pages/metodologia.astro";

const container = await AstroContainer.create();
const html = await container.renderToString(Methodology, {
	request: new Request("https://brechas.cl/metodologia"),
});
const links = Array.from(
	html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs),
	([, href, label]) => ({ href: decodeURI(href), label: label.trim() }),
);

test("the public methodology shows the editorial version and synthetic examples", () => {
	const title = methodology.match(/^# (.+ · \d+\.\d+)/)?.[1];
	expect(title).toBeDefined();
	expect(html.match(/<h1\b/g)).toHaveLength(1);
	expect(html.match(/<h1\b[^>]*>(.*?)<\/h1>/s)?.[1]).toContain(title);
	expect(html).toContain('lang="es-CL"');
	expect(html).not.toMatch(/<script\b/i);
	const examples = Array.from(
		html.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs),
		([, p]) => p,
	).filter((p) => p.includes("Ejemplo sintético"));
	expect(examples).toHaveLength(2);
	expect(examples.join(" ")).toContain("indeterminado");
});

test("readers can follow references to the original documents and their sections on GitHub", () => {
	const docs = "https://github.com/brechas-cl/brechas.cl/blob/main/docs/";
	expect(links).toContainEqual({
		href: `${docs}roadmap.md`,
		label: "hoja de ruta",
	});
	expect(links).toContainEqual({
		href: `${docs}fundamentos.md`,
		label: "carta fundacional",
	});
	for (const [, destination] of methodology.matchAll(
		/\]\(([\w-]+\.md#[^)]+)\)/g,
	)) {
		expect(links.map(({ href }) => href)).toContain(docs + destination);
	}
});

test("readers can jump to risk, Chile, sources, verification and publication safeguards", () => {
	for (const label of [
		"Qué entendemos por riesgo",
		"Cómo asignamos el nivel",
		"Qué casos consideramos en Chile",
		"Identidad de las fuentes",
		"Verificación y revisión humana",
		"Privacidad y autorización para publicar",
	]) {
		const link = links.find((item) => item.label === label);
		expect(link?.href).toMatch(/^#.+/);
		expect(html).toContain(`id="${link?.href.slice(1)}">${label}</h`);
	}
});

test("the named risk matrix associates all nine assessments with their Spanish row and column headers", () => {
	const tables = Array.from(html.matchAll(/<table\b[^>]*>(.*?)<\/table>/gs));
	expect(tables).toHaveLength(1);
	const table = tables[0][1];
	expect(table).toMatch(/<caption\b[^>]*>[^<]*riesgo[^<]*<\/caption>/i);

	const rows = Array.from(
		table.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs),
		([, row]) =>
			Array.from(
				row.matchAll(/<(th|td)\b([^>]*)>(.*?)<\/\1>/gs),
				([, tag, attributes, text]) => ({
					tag,
					scope: attributes.match(/\bscope="(\w+)"/)?.[1],
					label: text.trim(),
				}),
			),
	);
	const harms = [
		{ label: "Limitada", severity: "limited", category: "contact" },
		{ label: "Considerable", severity: "substantial", category: "account" },
		{ label: "Grave", severity: "severe", category: "health" },
	] as const;
	const exposures = [
		{ label: "Exposición contenida", evidence: "contained_pathway" },
		{ label: "Exposición posible", evidence: "possible_pathway" },
		{ label: "Exposición confirmada", evidence: "access" },
	] as const;
	const levels = {
		low: "Bajo",
		medium: "Medio",
		high: "Alto",
		critical: "Crítico",
		undetermined: "Indeterminado",
	};
	expect(rows).toHaveLength(4);
	expect(rows[0]).toEqual([
		{ tag: "th", scope: "col", label: "Gravedad del daño" },
		...exposures.map(({ label }) => ({ tag: "th", scope: "col", label })),
	]);
	for (const [index, { label, severity, category }] of harms.entries()) {
		const row = rows[index + 1];
		expect(row).toHaveLength(4);
		expect(row[0]).toEqual({ tag: "th", scope: "row", label });
		for (const [column, exposure] of exposures.entries()) {
			const sourceId = "notice";
			const { level } = assessRisk({
				dataCategories: [{ category, sourceId }],
				harm: { severity, sourceId, rationale: "Synthetic harm scenario" },
				exposure: [
					{
						evidence: exposure.evidence,
						sourceId,
						rationale: "Synthetic access scenario",
					},
				],
			});
			expect(row[column + 1], `${label} / ${exposure.label}`).toEqual({
				tag: "td",
				label: levels[level],
			});
		}
	}
});
