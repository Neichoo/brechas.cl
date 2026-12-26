import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { projectPublicRegistry } from "../src/domain/publication";
import { registrySchema } from "../src/domain/validation";
import { assertPublicOutput } from "../src/registry/output";
import {
	incident,
	organization,
	original,
	publicCopy,
	registry,
	syntheticAuthorization,
	syntheticReview,
} from "./fixtures/registry";

function output() {
	const root = mkdtempSync(join(tmpdir(), "brechas-output-"));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "index.html"), "<h1>Registro</h1>");
	return root;
}

function add(root: string, name: string, text: string) {
	const path = join(root, name);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
}

test("rejects an unauthorized summary in nested metadata without echoing the file or the match", () => {
	const snapshot = registrySchema.parse(registry);
	const dist = output();
	assertPublicOutput(snapshot, dist);
	add(
		dist,
		"data/nested/index.html",
		`<meta name="description" content="${incident.summary}">`,
	);
	expect(() => assertPublicOutput(snapshot, dist)).toThrow(
		/^Unsafe static output$/,
	);
});

test.each([
	["entries.json", JSON.stringify({ summary: 'Updated "summary" < 2' })],
	["entry.html", "<p>Updated &quot;summary&quot; &lt; 2</p>"],
	[
		"entry.html",
		String.raw`<script>const summary = "Updated \"summary\" \u003C 2";</script>`,
	],
	["entry.js", String.raw`const summary = "Updated \"summary\" \u003c 2";`],
])("rejects escaped unprojected copy (case %#)", (name, text) => {
	const snapshot = registrySchema.parse({
		...registry,
		incidents: [{ ...incident, summary: 'Updated "summary" < 2' }],
	});
	const dist = output();
	add(dist, name, text);
	expect(() => assertPublicOutput(snapshot, dist)).toThrow(
		/^Unsafe static output$/,
	);
});

test("fails closed on missing, empty or linked output without reporting unsafe paths", () => {
	const dist = output();
	const link = join(dist, "private-path");
	const snapshot = registrySchema.parse(registry);
	expect(() => assertPublicOutput(snapshot, link)).toThrow(
		/^Unsafe static output$/,
	);
	const other = output();
	rmSync(join(other, "index.html"));
	expect(() => assertPublicOutput(snapshot, other)).toThrow(
		/^Unsafe static output$/,
	);
	symlinkSync(other, link, "junction");
	expect(() => assertPublicOutput(snapshot, dist)).toThrow(
		/^Unsafe static output$/,
	);
});

// The three incidents share their copy, organization and citations. Only the
// first is published; the second has changed since the synthetic decisions.
const data = registrySchema.parse({
	...registry,
	incidents: ["published-case", "outdated-case", "excluded-case"].map((id) => ({
		...incident,
		id,
		publicCopy,
	})),
});
const [current, previous] = data.incidents.map((item) =>
	syntheticAuthorization(item, data),
);
const excluded = data.incidents[2];
const mixed = registrySchema.parse({
	...data,
	organizations: [
		...data.organizations,
		{
			...organization,
			id: "other-group",
			name: "Unlinked group",
			sector: "Unlinked sector",
			country: "Unlinked country",
		},
	],
	incidents: [
		current,
		{
			...previous,
			publicCopy: { ...publicCopy, title: "Changed & unreviewed" },
		},
		{
			...excluded,
			editorialReview: syntheticReview(excluded, data, "excluded"),
		},
	],
});

test("allows projected and shared information, ordinary words and partial ID matches", () => {
	const dist = output();
	add(
		dist,
		"cases/published-case/index.html",
		`<h1>${publicCopy.title}</h1><p>${incident.summary}</p><a href="${original.url}">${organization.name}</a>`,
	);
	add(dist, "app.js", 'const request = "pending"; const report = "revision";');
	add(
		dist,
		"info.html",
		"<p>Previous revision: see the report in the request.</p>",
	);
	add(dist, "config.json", '{"request": true}');
	add(
		dist,
		"outdated-case-study.json",
		JSON.stringify({ title: publicCopy.title, id: current.id }),
	);
	assertPublicOutput(mixed, dist);
});

const pendingName = registrySchema.parse({
	...registry,
	organizations: [{ ...organization, name: "Nublaficticia" }],
});

test.each([
	["page.html", "<h1>Incidente de Nublaficticia</h1>"],
	[
		"page.html",
		'<meta property="og:title" content="Incidente de Nublaficticia">',
	],
	["index.json", '{"title":"Incidente de Nublaficticia"}'],
	[
		"page.html",
		'<script type="application/ld+json">{"headline":"Incidente de Nublaficticia"}</script>',
	],
])(
	"rejects an omitted organization named in public text (case %#)",
	(file, text) => {
		const dist = output();
		add(dist, file, text);
		expect(() => assertPublicOutput(pendingName, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);

test("does not treat partial names or code identifiers as organization mentions", () => {
	const dist = output();
	add(
		dist,
		"page.html",
		"<h1>Nublaficticias</h1><script>let Nublaficticia = 1;</script>",
	);
	add(dist, "app.js", "const Nublaficticia = 2;");
	add(dist, "index.json", '{"Nublaficticia":"Incidente de Nublaficticias"}');
	assertPublicOutput(pendingName, dist);
});

test("rejects a withdrawn one-word page title with the site suffix but allows it in prose", () => {
	const title = "Comunicadosintético";
	const data = registrySchema.parse({
		...registry,
		incidents: [
			{
				...incident,
				publicCopy: { ...publicCopy, title: `${title} actualizado` },
			},
			{
				...incident,
				id: "previous-case",
				publicCopy: { ...publicCopy, title },
			},
		],
	});
	const [published, withdrawn] = data.incidents.map((item) =>
		syntheticAuthorization(item, data),
	);
	const snapshot = registrySchema.parse({
		...data,
		incidents: [
			published,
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
		],
	});
	const dist = output();
	add(
		dist,
		"current.html",
		`<title>${title} actualizado | brechas.cl</title><p>Revisa el ${title}.</p>`,
	);
	assertPublicOutput(snapshot, dist);
	add(dist, "previous.html", `<title>${title} | brechas.cl</title>`);
	expect(() => assertPublicOutput(snapshot, dist)).toThrow(
		/^Unsafe static output$/,
	);
});

test.each([
	"Nublaficticia",
	"Nublaficticia Norte",
	"Synthetic incident",
	"Synthetic account",
])(
	"allows complete projected names and titles but rejects a separate omitted prefix (case %#)",
	(prefix) => {
		const name = "Nublaficticia Norte & Sur";
		const title = 'Synthetic incident "notice"';
		const data = registrySchema.parse({
			organizations: [
				{ ...organization, name },
				{
					...organization,
					id: "other-group",
					name: prefix === "Nublaficticia" ? prefix : "Nublaficticia Norte",
				},
			],
			sources: [
				{ ...original, title },
				registry.sources[1],
				{
					...original,
					id: "other-source",
					title: "Synthetic incident",
					url: "https://synthetic.test/other",
				},
			],
			incidents: [
				{ ...incident, publicCopy },
				{
					...incident,
					id: "other-case",
					publicCopy: { ...publicCopy, title: "Synthetic account" },
				},
			],
		});
		const snapshot = registrySchema.parse({
			...data,
			incidents: [
				syntheticAuthorization(data.incidents[0], data),
				data.incidents[1],
			],
		});
		const dist = output();
		const html = `<meta property="og:title" content="Synthetic incident &quot;notice&quot;"><h1>${publicCopy.title}</h1><p>${name.replace("&", "&amp;")}</p><cite>${title}</cite>`;
		const projected = projectPublicRegistry(snapshot);
		add(dist, "registry.json", JSON.stringify(projected));
		add(dist, "page.html", html);
		assertPublicOutput(snapshot, dist);
		add(dist, "page.html", `${html}<p>${prefix}</p>`);
		expect(() => assertPublicOutput(snapshot, dist)).toThrow(
			/^Unsafe static output$/,
		);
		add(dist, "page.html", html);
		add(dist, "registry.json", JSON.stringify([prefix, projected]));
		expect(() => assertPublicOutput(snapshot, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);

test("allows a longer projected URL but still rejects a separate omitted URL in the same output", () => {
	const url = `${original.url}?folio=23`;
	const linked = `${url}7&lang=es`;
	const data = registrySchema.parse({
		...registry,
		sources: [
			{ ...original, url: linked },
			registry.sources[1],
			{ ...original, id: "unused", url },
		],
		incidents: [{ ...incident, publicCopy }],
	});
	const snapshot = registrySchema.parse({
		...data,
		incidents: [syntheticAuthorization(data.incidents[0], data)],
	});
	const dist = output();
	add(dist, "links.html", `<a href="${linked.replace("&", "&amp;")}">Ver</a>`);
	assertPublicOutput(snapshot, dist);
	for (const entries of [[url], [linked, url], [url, linked]]) {
		add(dist, "sources.json", JSON.stringify(entries));
		expect(() => assertPublicOutput(snapshot, dist)).toThrow(
			/^Unsafe static output$/,
		);
	}
});

const simpleIds = registrySchema.parse({
	...registry,
	incidents: ["pruebasintetica", "791"].map((id) => ({ ...incident, id })),
});

test("allows ordinary counts, words, source-like keys and partial incident IDs", () => {
	const dist = output();
	add(dist, "data.json", '{"count":791,"request":true,"7910":{}}');
	add(dist, "index.tsv", "1\tpruebasintetica-otra\t1791");
	add(
		dist,
		"index.html",
		'<a href="/cases/pruebasinteticas">La pruebasintetica suma 791 casos.</a><a href="/brechas/pruebasinteticas.html">Ver</a>',
	);
	assertPublicOutput(simpleIds, dist);
});

test.each([
	["cases/791/index.html", "ok"],
	["listing.html", '<a href="/cases/pruebasintetica">Ver</a>'],
	["listing.html", '<a href="/brechas/pruebasintetica.html">Ver</a>'],
	[
		"detail.html",
		'<meta property="og:url" content="https://synthetic.test/cases/791">',
	],
	["data.json", '{"pruebasintetica":{}}'],
	["data.json", '{"791":{}}'],
	["search.tsv", "0\tpruebasintetica\t1"],
	["search.tsv", "id\tindex\n791\t1"],
	["search.tsv", "0\t791\r\n"],
])(
	"rejects whole omitted incident IDs in structured output (case %#)",
	(name, text) => {
		const dist = output();
		add(dist, name, text);
		expect(() => assertPublicOutput(simpleIds, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);

test.each([
	["nested/outdated-case/index.html", "ok"],
	["deep/assets/excluded-case.bin", "ok"],
	["listing.html", `<a href="/cases/${excluded.id}/">Leer más</a>`],
	["history.json", JSON.stringify({ id: previous.id })],
	["items.html", "<code>request</code>"],
	["data.js", "const id = 'report';"],
	["search/index", `0\t${previous.id}\t1`],
	["_astro/bundle.js", 'const data = "Unlinked group";'],
	["data.json", '{"sector":"Unlinked sector"}'],
	["results.html", "<span>Unlinked country</span>"],
	[".assets/data.bin", `\u0000${registry.sources[2].url}\u0000`],
	["feed.xml", "<title>Changed &amp; unreviewed</title>"],
])(
	"rejects unprojected records in any file or directory (case %#)",
	(name, text) => {
		const dist = output();
		add(dist, name, text);
		expect(() => assertPublicOutput(mixed, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);

test.each([
	"const data = {editorialReview:{}}",
	'<div data-entry="{&quot;privacyReview&quot;:{}}"></div>',
	'<meta name="publicationDecision" content="authorized">',
	'{"revision":"other"}',
	'{"documentVersion":1}',
	JSON.stringify({ otherScenario: true }),
	'{"rationale":"other"}',
	`<p>${current.editorialReview.reviewer}</p>`,
	current.privacyReview.rationale,
	current.publicationDecision.authorizedBy,
	current.publicationDecision.revision,
	incident.risk.exposure[0].rationale,
])(
	"rejects internal fields and values even for authorized records (case %#)",
	(value) => {
		const dist = output();
		add(dist, "nested/data", value);
		expect(() => assertPublicOutput(mixed, dist)).toThrow(
			/^Unsafe static output$/,
		);
	},
);
