import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, serializeWikiMarkdown } from "../src/shared/document/markdown.js";

it("round-trips rich blocks and inline formatting through editable Markdown", () => {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const text = { type: "text", text: "A label" };
  const paragraph = {
    type: "paragraph",
    attrs: { textAlign: "right" },
    content: [
      {
        ...text,
        marks: [
          {
            type: "textStyle",
            attrs: {
              fontSize: "18px",
              fontFamily: "serif",
              lineHeight: "1.5",
              color: "#2563eb",
              backgroundColor: "#eeeeee",
            },
          },
          { type: "highlight", attrs: { color: "#88ffaa" } },
          { type: "subscript" },
        ],
      },
      { type: "inlineMath", attrs: { latex: "a+b" } },
      { type: "emoji", attrs: { name: "smile" } },
      {
        ...text,
        marks: [{ type: "superscript" }, { type: "rubyText", attrs: { rt: "Reading" } }],
      },
    ],
  };
  const doc = editor.schema.nodeFromJSON({
    type: "doc",
    content: [
      paragraph,
      {
        type: "details",
        content: [
          { type: "detailsSummary", content: [text] },
          { type: "detailsContent", content: [paragraph] },
        ],
      },
      { type: "wikiCallout", content: [paragraph] },
      { type: "blockMath", attrs: { latex: "x^2" } },
      { type: "codeBlock", attrs: { language: "typescript" }, content: [text] },
    ],
  });
  const markdown = serializeWikiMarkdown(editor, doc);
  expect(parseWikiMarkdown(editor, markdown).eq(doc)).toBe(true);
  editor.destroy();
});
it("refuses CSS and remote resources smuggled through style attributes", () => {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  for (const key of ["fontFamily", "fontSize", "lineHeight", "backgroundColor"]) {
    const block = {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "X",
          marks: [
            {
              type: "textStyle",
              attrs: { [key]: "serif;background:url(https://example.com/log)" },
            },
          ],
        },
      ],
    };
    expect(() => parseWikiMarkdown(editor, `:::wiki rich ${JSON.stringify(block)}`)).toThrow();
  }
  editor.destroy();
});
