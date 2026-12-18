import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";

import { createWikiExtensions, parseWikiMarkdown } from "../src/web/editor/markdown.js";
import {
  anchorHighlights,
  commentAt,
  insertMention,
  mentionParts,
  queryMention,
  splitProposals,
} from "../src/web/review/model.js";

it("submits independent formatting and text edits against the same immutable source", () => {
  const items = splitProposals("First\n\nSecond\n\nThird", "**First**\n\nSecond\n\nNew third");
  expect(items).toEqual(["**First**\n\nSecond\n\nThird", "First\n\nSecond\n\nNew third"]);
});
it("keeps the original header on independent body edits and groups mixed edits", () => {
  const header = "\ufeff---\r\ntags: []\r\n---\r\n";
  const base = "First\n\nSecond\n\nThird",
    after = "**First**\n\nSecond\n\nNew third";
  expect(splitProposals(header + base, header + after)).toEqual([
    header + "**First**\n\nSecond\n\nThird",
    header + "First\n\nSecond\n\nNew third",
  ]);
  const mixed = header.replace("[]", "[QA]") + after;
  expect(splitProposals(header + base, mixed)).toEqual([mixed]);
});
it("keeps a structural change, a source-only edit and oversize batches atomic", () => {
  expect(splitProposals("Text", "Text\n\nText")).toEqual(["Text\n\nText"]);
  expect(splitProposals("A", "<section>B</section>")).toEqual(["<section>B</section>"]);
  const source = "a\n\n".repeat(22).trim();
  const target = source.replaceAll("a", "b");
  expect(splitProposals(source, target)).toEqual([target]);
});
it("renders overlapping discussion highlights, ignoring resolved, stale and orphan targets", () => {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const doc = parseWikiMarkdown(editor, "Hello world");
  const anchor = { from: 1, to: 7, revision: 5, quote: "Hello " };
  const threads = [
    { id: "first", mappedAnchor: anchor },
    { id: "second", mappedAnchor: { ...anchor, from: 4, to: 10 } },
    { id: "stale", mappedAnchor: { ...anchor, revision: 1 } },
    { id: "resolved", mappedAnchor: anchor, resolvedAt: "today" },
    { id: "orphan", anchor, mappedAnchor: null },
  ].map((item) => ({ resolvedAt: null, ...item }));
  const highlights = anchorHighlights(doc, threads, 5);
  expect(highlights.find()).toHaveLength(2);
  expect(commentAt(highlights, 5)).toEqual(["first", "second"]);
  expect(commentAt(highlights, 7)).toEqual(["second"]);
  editor.destroy();
});
it("offers mentions at the caret and resolves identity without trusting the saved label", () => {
  const source = "Hello @Ali, Robin";
  const query = queryMention(source, 10);
  expect(query).toEqual({ from: 6, to: 10, term: "Ali" });
  expect(queryMention("a@b", 3)).toBeNull();
  if (!query) throw new Error("Missing mention");
  const result = insertMention(source, query, { name: "Alice", id: "u" });
  expect(result.body).toBe("Hello @[Alice](user:u), Robin");
  expect(mentionParts(result.body, new Map([["u", "Alicia"]]))).toEqual([
    "Hello ",
    { name: "Alicia", id: "u" },
    ", Robin",
  ]);
  expect(mentionParts("@[Secret](user:gone)", new Map())).toEqual([{ name: undefined, id: "gone" }]);
});

it("marks additions, deletion widgets and pure styling without mutating the proposal", async () => {
  const { proposalMarks } = await import("../src/web/review/model.js");
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const before = parseWikiMarkdown(editor, "Old word\n\nText");
  const after = parseWikiMarkdown(editor, "New word\n\n**Text**");
  const marks = proposalMarks(before, after, (type) => type).find();
  expect(marks.map((d) => d.spec.kind)).toEqual(expect.arrayContaining(["removed", "inserted", "format"]));
  expect(after.textContent).toBe("New wordText");
  editor.destroy();
});
it("limits range decisions to suggestions fully inside the current selection", async () => {
  const { suggestionsWithin } = await import("../src/web/review/model.js");
  const baseContent = "First\n\nLast";
  const rows = [
    { id: "a", baseContent, content: "One\n\nLast" },
    { id: "b", baseContent, content: "First\n\nTwo" },
    { id: "both", baseContent, content: "A\n\nB" },
    { id: "stale", baseContent: "First", content: "One" },
  ];
  expect([...suggestionsWithin(rows, baseContent, { from: 1, to: 6 })]).toEqual(["a"]);
  const prefix = "\uFEFF---\r\ntags: [QA]\r\n---\r\n";
  const labeled = rows.map((row) => ({
    ...row,
    baseContent: prefix + row.baseContent,
    content: prefix + row.content,
  }));
  labeled.push({
    id: "metadata",
    baseContent: prefix + baseContent,
    content: prefix.replace("QA", "Ops") + rows[0].content,
  });
  expect([...suggestionsWithin(labeled, prefix + baseContent, { from: 1, to: 6 })]).toEqual(["a"]);
});
it.each([
  ["A\n\nB", "B\n\nA"],
  ["A\n\nAB", "AB\n\nABC"],
  ["**Same**\n\nSame", "Same\n\n**Same**"],
  ["First\n\nSecond\n\nThird", "Second\n\nThird\n\nFirst"],
  ["One two\n\nThree", "One\n\ntwo Three"],
  ["First\n\nSecond\n\nThird", "Fi\n\nrst\n\nSecond Third"],
  ["Alpha\n\nBeta", "Bet**a**\n\nAlpha"],
])("preserves moves and joins as a single proposal for %s", (source, target) => {
  expect(splitProposals(source, target)).toEqual([target]);
});

it("retains a source-formatted proposal when batching would rewrite its line breaks", () => {
  const before = "\ufeffFirst\r\n\r\nSecond\n\nThird\r\n";
  const after = before.replace("First", "**First**").replace("Third", "New third");
  expect(splitProposals(before, after)).toEqual([after]);
});
