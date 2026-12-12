import { expect, it } from "vitest";
import {
	documentLinkInput,
	relatedDocumentsMarkdown,
} from "../src/domain/document-links.js";
import { readDocumentLink } from "../src/domain/document-url.js";
import { expandableIds } from "../src/web/page-tree.js";

it("accepts internal and external URLs and trims the title", () => {
	expect(
		documentLinkInput.parse({
			title: "  Résumé template  ",
			url: " /dashboard/wiki#page=1 ",
		}),
	).toEqual({ title: "Résumé template", url: "/dashboard/wiki#page=1" });
	expect(
		documentLinkInput.safeParse({
			title: "Spec",
			url: "https://example.com/doc",
		}).success,
	).toBe(true);
});
it.each([
	"javascript:alert(1)",
	"data:text/html,test",
	"//example.com",
	"/\\evil.com",
	"https://user:pass@example.com/",
	"https://example.com/\nfile",
	"ftp://example.com",
	"relative/path",
])("rejects the unsafe URL %s", (url) => {
	expect(documentLinkInput.safeParse({ title: "Spec", url }).success).toBe(
		false,
	);
});
it("exports links as valid Markdown without changing the page text", () => {
	expect(relatedDocumentsMarkdown([])).toBe("");
	const result = relatedDocumentsMarkdown([
		{ title: "A [B]", url: "https://example.com/a>" },
	]);
	expect(result).toContain("A \\[B\\]");
	expect(result).toContain("https://example.com/a%3E");
});
it("finds all expandable branches, including nested branches", () => {
	const page = (id: string) =>
		({ id }) as import("../src/contracts.js").PageSummary;
	expect([
		...expandableIds([
			{
				page: page("a"),
				children: [
					{ page: page("b"), children: [{ page: page("c"), children: [] }] },
				],
			},
		]),
	]).toEqual(["a", "b"]);
});

it("validates the form fields consistently on the client and server", () => {
	for (const input of [
		{ title: " Document ", url: " /dashboard/wiki " },
		{ title: "", url: "https://example.com" },
		{ title: "x", url: "javascript:alert(1)" },
		{ title: "x", url: "https://example.com/doc" },
	]) {
		const parsed = documentLinkInput.safeParse(input);
		expect(readDocumentLink(input)).toEqual(
			parsed.success ? parsed.data : null,
		);
	}
});
