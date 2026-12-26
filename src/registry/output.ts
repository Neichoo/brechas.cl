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

function contains(text: string, marker: string, incidentId: boolean) {
	// Avoid matching ordinary counts and words like 'request' in code and prose.
	if (/^(?:\p{L}+|\d+)$/u.test(marker)) {
		// An incident can also be a final path segment, index key or TSV cell.
		if (
			incidentId &&
			(new RegExp(`/${marker}(?=["'?#<>\\s]|$)`).test(text) ||
				text.includes(`"${marker}"`) ||
				new RegExp(`(?:^|\\t)${marker}\\t|\\t${marker}$`, "m").test(text))
		)
			return true;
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

function containsOmittedUrl(text: string, marker: string, linked: string[]) {
	// A public link can start with an omitted URL. Exempt only that occurrence.
	let index = text.indexOf(marker);
	while (index !== -1) {
		if (
			!linked.some(
				(url) => url.startsWith(marker) && text.startsWith(url, index),
			)
		)
			return true;
		index = text.indexOf(marker, index + marker.length);
	}
	return false;
}

function inspect(registry: Registry, dist: string) {
	const incidentIds = new Set(registry.incidents.map(({ id }) => id));
	const urls = new Set(registry.sources.map(({ url }) => url));
	const projected = projectPublicRegistry(registry);
	const linked = projected.sources.flatMap(({ url }) => [
		url,
		url.replaceAll("&", "&amp;"),
	]);
	const omitted = markers(registry);
	for (const value of markers(projected)) omitted.delete(value);
	// Serialized JSON can also be embedded in HTML and scripts.
	for (const value of Array.from(omitted))
		omitted.add(JSON.stringify(value).slice(1, -1));
	function check(text: string) {
		if (internalField.test(text) || internalKey.test(text)) {
			throw new Error("Unsafe static output");
		}
		for (const marker of omitted) {
			const match = urls.has(marker)
				? containsOmittedUrl(text, marker, linked)
				: contains(text, marker, incidentIds.has(marker));
			if (match) throw new Error("Unsafe static output");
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
				// Astro's define:vars escapes '<' in inline JSON.
				const decoded = text
					.replace(/\\u003[cC]/g, "<")
					.replaceAll("&quot;", '"')
					.replaceAll("&#39;", "'")
					.replaceAll("&lt;", "<")
					.replaceAll("&gt;", ">")
					.replaceAll("&amp;", "&");
				if (decoded !== text) check(decoded);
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
