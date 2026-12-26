/** Verify proposal markings and selection limits, including Markdown metadata. */
import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown } from "../../../shared/document/markdown.js";
it("marks additions, deletion widgets and pure styling without mutating the proposal", async () => {
  const { proposalMarks } = await import("./proposal-marks.js");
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
  const { suggestionsWithin } = await import("./proposal-marks.js");
  const baseContent = "First\n\nLast";
  const firstChange = "One\n\nLast";
  const rows = [
    { id: "a", baseContent, content: firstChange },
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
    content: prefix.replace("QA", "Ops") + firstChange,
  });
  expect([...suggestionsWithin(labeled, prefix + baseContent, { from: 1, to: 6 })]).toEqual(["a"]);
});
