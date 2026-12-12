import { expect, it } from "vitest";
import {
	mergeSuggestions,
	resolveAnchors,
	validateProposals,
} from "../src/server/store/review-content.js";

it("merges independent text, mark and structural proposals even when other authors edited the title or body", () => {
	const baseContent = "Intro\n\nShop apples\n\nClosing";
	expect(
		mergeSuggestions("New intro\n\nShop apples\n\nClosing", [
			{ baseContent, content: "Intro\n\n**Shop** apples\n\nClosing" },
			{ baseContent, content: "Intro\n\nShop grapes\n\nClosing" },
			{ baseContent, content: "Intro\n\nShop apples\n\n## Closing" },
		]),
	).toBe("New intro\n\n**Shop** grapes\n\n## Closing");
	expect(
		mergeSuggestions("New headline\n\nIntro unchanged", [
			{
				baseContent: "Headline\n\nIntro unchanged",
				content: "Headline\n\nIntro split\n\nSecond block",
			},
		]),
	).toBe("New headline\n\nIntro split\n\nSecond block");
});
it("fails closed on overlapping edits, duplicate insertion points and unsafe URLs", () => {
	expect(() =>
		mergeSuggestions("A final draft", [
			{ baseContent: "A first draft", content: "A third draft" },
		]),
	).toThrow();
	expect(() =>
		mergeSuggestions("ABC", [{ baseContent: "AC", content: "AXC" }]),
	).toThrow();
	expect(() =>
		validateProposals("old", ["[bad](javascript:alert(1))"]),
	).toThrow();
});
it("keeps overlapping threads attached across unrelated edits, orphans deleted or ambiguous targets and handles empty node quotes", () => {
	const anchor = { revision: 1, from: 1, to: 6, quote: "Hello" };
	const resolve = resolveAnchors({
		content: "Start\n\nHello there",
		revision: 2,
	});
	expect(resolve(anchor, "Hello there")).toMatchObject({
		from: 8,
		to: 13,
		revision: 2,
		quote: "Hello",
	});
	expect(
		resolve({ ...anchor, from: 2, quote: "ello" }, "Hello there"),
	).toMatchObject({ from: 9, to: 13 });
	expect(
		resolveAnchors({ content: "Bye", revision: 3 })(anchor, "Hello there"),
	).toBeNull();
	expect(
		resolveAnchors({ content: "Hello\n\nHello", revision: 3 })(anchor, "Hello"),
	).toBeNull();
	expect(
		resolveAnchors({ content: "Line\n\n---", revision: 3 })(
			{ revision: 1, from: 0, to: 1, quote: "" },
			"---",
		),
	).toMatchObject({ from: 6, to: 7 });
});

it.each([
	["A\n\nB", "B\n\nA", "A\n\nBx"],
	["The dog", "The cat", "The dog barks"],
	["The dog", "The hotdog", "The dog barks"],
	["Shop apples", "Shop pineapples", "Shop grapes"],
	["A\n\nA", "A", "X\n\nA"],
	["A\n\nA", "A", "Ax\n\nA"],
	["A A", "A", "X A"],
	["Cats eat\n\nDogs eat", "Dogs eat\n\nCats eat", "Cats sleep\n\nDogs eat"],
	["A\n\nB", "B\n\nA", "A\n\nB\n\nC"],
	["A\n\nA", "A", "## A\n\nA"],
])(
	"conflicts when a stale target changed, moved or became ambiguous (%s, %s, %s)",
	(baseContent, head, content) => {
		expect(() => mergeSuggestions(head, [{ baseContent, content }])).toThrow(
			expect.objectContaining({ status: 409 }),
		);
	},
);

it("preserves independent edits to the same paragraph or earlier blocks", () => {
	expect(
		mergeSuggestions("A dog", [
			{ baseContent: "The dog", content: "The dog barks" },
		]),
	).toBe("A dog barks");
	expect(
		mergeSuggestions("New\n\nA\n\nB", [
			{ baseContent: "A\n\nB", content: "A\n\nBx" },
		]),
	).toBe("New\n\nA\n\nBx");
});

it("uses paragraph context for repeated quotes without reattaching a removed target to another occurrence", () => {
	const base = "First book\n\nLast book";
	const anchor = { revision: 1, from: 7, to: 11, quote: "book" };
	expect(
		resolveAnchors({
			content: "Start\n\nFirst book\n\nLast book",
			revision: 2,
		})(anchor, base),
	).toMatchObject({ from: 14, to: 18 });
	expect(
		resolveAnchors({ content: "Last book", revision: 2 })(anchor, base),
	).toBeNull();
});
