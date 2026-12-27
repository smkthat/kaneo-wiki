// @vitest-environment jsdom
/** Verify CodeRabbit's declaration/card reports against the current canonical reader and writer. */
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, requiresMarkdownSource, serializeWikiMarkdown } from "./markdown.js";
import { serializeWikiDirectives } from "./markdown-codec.js";

let editor: Editor | undefined;
/** Use the actual project schema and editor package. */
function open() {
  return (editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  }));
}
afterEach(() => editor?.destroy());

it.each(["", "\n", "\r\n", "\n\n", "\r\n\r\n"])(
  "keeps an EOF declaration reversible after editing, suffix %j",
  (suffix) => {
    const instance = open();
    const original = ":::wiki syntax 2" + suffix;
    const empty = parseWikiMarkdown(instance, original);
    expect(serializeWikiMarkdown(instance, empty)).toBe(original);
    const plain = instance.schema.node(
      "doc",
      null,
      instance.schema.node("paragraph", null, instance.schema.text("Hello")),
    );
    const rich = instance.schema.node(
      "doc",
      null,
      instance.schema.node("paragraph", { textAlign: "right" }, instance.schema.text("Hello")),
    );
    const mixed = instance.schema.node("doc", null, [rich.firstChild!, plain.firstChild!]);
    const list = instance.schema.node("bulletList", null, instance.schema.node("listItem", null, plain.firstChild!));
    const separated = instance.schema.node("doc", null, [list, list]);
    for (const doc of [plain, rich, mixed, separated]) {
      for (const serialize of [serializeWikiMarkdown, serializeWikiDirectives]) {
        const source = serialize(instance, doc);
        expect(() => parseWikiMarkdown(instance, source)).not.toThrow();
        expect(parseWikiMarkdown(instance, source).eq(doc)).toBe(true);
        parseWikiMarkdown(instance, original);
      }
    }
  },
);

it.each(["bad.id", "", "bad id"])(
  "rejects a malformed standalone card anchor %j while preserving prose examples",
  (anchor) => {
    const instance = open();
    const card = `![[task:t1]]{#${anchor}}`;
    expect(requiresMarkdownSource(card)).toBe(true);
    expect(() => parseWikiMarkdown(instance, card)).toThrow();
    for (const source of [`Example ${card}`, `${card} in prose`, `\`${card}\``, `\\${card}`]) {
      expect(requiresMarkdownSource(source)).toBe(false);
      expect(parseWikiMarkdown(instance, source).textContent).toBe(source.replace(/^`|`$/g, "").replace(/^\\/, ""));
    }
  },
);
