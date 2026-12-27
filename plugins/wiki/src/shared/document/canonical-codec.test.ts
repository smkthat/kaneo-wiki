/** Verify the single C grammar and explicit rich fallback without a legacy reader. */
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { createWikiExtensions } from "./markdown.js";
import { inspectWikiSource, parseWikiMarkdown, serializeWikiMarkdown } from "./markdown-codec.js";

const editors: Editor[] = [];
function codec() {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  editors.push(editor);
  return editor;
}
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()));

it("uses C for ordinary unmarked Markdown and writes C without a format option", () => {
  const editor = codec();
  const doc = parseWikiMarkdown(editor, "Before [[task:t1]] after @[user:u1]");
  const kinds: string[] = [];
  doc.descendants((node) => {
    if (node.type.name.startsWith("wikiEntity")) kinds.push(node.type.name);
  });
  expect(kinds).toEqual(["wikiEntityInline", "wikiEntityMention"]);
  const fresh = codec();
  expect(serializeWikiMarkdown(fresh, fresh.schema.nodeFromJSON(doc.toJSON()))).toBe(
    "Before [[task:t1]] after @[user:u1]",
  );
});

it("preserves rich content through the explicit current fallback", () => {
  const editor = codec();
  const json = { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Aligned" }] };
  const doc = inspectWikiSource(editor, ":::wiki rich " + JSON.stringify(json));
  const output = serializeWikiMarkdown(editor, doc);
  expect(output).toContain(":::wiki rich ");
  expect(inspectWikiSource(editor, output).eq(doc)).toBe(true);
});

it.each([
  { type: "wikiEntityCard", attrs: { kind: "task", id: "t1" } },
  { type: "paragraph", content: [{ type: "wikiEntityInline", attrs: { kind: "page", id: "p1" } }] },
])("keeps old JSON directives unsupported for source recovery (%j)", (json) => {
  expect(() => inspectWikiSource(codec(), ":::wiki " + JSON.stringify(json))).toThrow();
});

it("rejects non-user Mention even inside a current rich fallback", () => {
  const json = { type: "paragraph", content: [{ type: "wikiEntityMention", attrs: { kind: "task", id: "t1" } }] };
  expect(() => inspectWikiSource(codec(), ":::wiki rich " + JSON.stringify(json))).toThrow();
});
