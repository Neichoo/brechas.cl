import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { projectPublicRegistry } from "../domain/publication.ts";
import type { Registry } from "../domain/validation.ts";

const internalField =
	/\b(?:editorialReview|privacyReview|publicationDecision|publicCopy|documentVersion|reviewedOn|factsChecked|publicSourcesChecked|combinationRisk|authorizedBy|authorizedOn|withdrawnBy|withdrawnOn|otherScenario|unresolvedConflict|riskExplanation)\b/;
// Common words only indicate an editorial field as object keys.
const internalKey =
	/[{,]\s*["']?(?:reviewer|decision|revision|rationale|evidence|harm)["']?\s*:/;

// Compare identifying strings and free text, not dates, counts or enum values.
const fields = new Set([
	"id",
	"name",
	"sector",
	"country",
	"title",
	"url",
	"publisher",
	"summary",
	"uncertainty",
	"recommendedActions",
	"riskExplanation",
	"explanation",
	"unresolvedConflict",
	"rationale",
	"reviewer",
	"authorizedBy",
	"withdrawnBy",
	"revision",
]);

function markers(snapshot: unknown) {
	const values = new Set<string>();
	function visit(value: unknown, key: string) {
		if (typeof value === "string" && fields.has(key)) values.add(value);
		else if (Array.isArray(value)) {
			for (const item of value) visit(item, key);
		} else if (value && typeof value === "object") {
			for (const [field, item] of Object.entries(value)) visit(item, field);
		}
	}
	visit(snapshot, "");
	return values;
}

function contains(text: string, marker: string) {
	// Avoid matching ordinary counts and words like 'request' in code and prose.
	if (/^(?:\p{L}+|\d+)$/u.test(marker)) {
		return (
			text === marker ||
			text.startsWith(`${marker}.`) ||
			text.includes(`>${marker}<`) ||
			text.includes(`/${marker}/`) ||
			new RegExp(`["']${marker}["'](?!\\s*:)`).test(text)
		);
	}
	if (/^[a-z0-9-]+$/.test(marker)) {
		return new RegExp(`(?<![\\w-])${marker}(?![\\w-])`).test(text);
	}
	return text.includes(marker);
}

function inspect(registry: Registry, dist: string) {
	const omitted = markers(registry);
	for (const value of markers(projectPublicRegistry(registry)))
		omitted.delete(value);
	// Serialized JSON can also be embedded in HTML and scripts.
	for (const value of Array.from(omitted))
		omitted.add(JSON.stringify(value).slice(1, -1));
	function check(text: string) {
		if (internalField.test(text) || internalKey.test(text)) {
			throw new Error("Unsafe static output");
		}
		for (const marker of omitted) {
			if (contains(text, marker)) throw new Error("Unsafe static output");
		}
	}
	let files = 0;
	function scan(directory: string) {
		for (const file of readdirSync(directory, { withFileTypes: true })) {
			check(file.name);
			const path = join(directory, file.name);
			if (file.isDirectory()) scan(path);
			else if (file.isFile()) {
				const text = readFileSync(path, "utf8");
				check(text);
				const html = text
					.replaceAll("&quot;", '"')
					.replaceAll("&#39;", "'")
					.replaceAll("&lt;", "<")
					.replaceAll("&gt;", ">")
					.replaceAll("&amp;", "&");
				if (html !== text) check(html);
				files++;
			} else throw new Error("Unexpected output type");
		}
	}
	if (lstatSync(dist).isDirectory()) scan(dist);
	if (!files) throw new Error("Missing output");
}

export function assertPublicOutput(registry: Registry, dist: string) {
	try {
		inspect(registry, dist);
	} catch {
		// File system errors can contain a rejected path.
		throw new Error("Unsafe static output");
	}
}
