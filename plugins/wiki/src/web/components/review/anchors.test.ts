import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown } from "../../../shared/document/markdown.js";
import { anchorHighlights, commentAt } from "./anchors.js";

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
