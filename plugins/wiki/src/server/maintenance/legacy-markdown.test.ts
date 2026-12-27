import { afterAll, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createWikiExtensions, parseWikiMarkdown } from "../../shared/document/markdown.js";
import { splitWikiSource } from "../../domain/source-body.js";
import { taskOccurrences } from "../../domain/task-occurrences.js";
import { MAX_CONTENT_LENGTH } from "../../domain/limits.js";
import { convertLegacyMarkdown } from "./legacy-markdown.js";

const editor = new Editor({
  element: null,
  extensions: createWikiExtensions(),
  content: { type: "doc", content: [{ type: "paragraph" }] },
});
afterAll(() => editor.destroy());
const kinds = ["user", "task", "page", "project"];
const displays = ["mention", "inline", "link", "card"];
const combinations = kinds.flatMap((kind) => displays.map((display) => ({ kind, display })));
function entity(kind: string, display: string) {
  const attrs = { kind, id: "target-1" };
  if (display === "card") return { type: "wikiEntityCard", attrs: { ...attrs, blockId: "stable" } };
  return {
    type: "paragraph",
    content:
      display === "link"
        ? [{ type: "text", text: "Read the decision", marks: [{ type: "wikiEntityLink", attrs }, { type: "bold" }] }]
        : [{ type: display === "mention" ? "wikiEntityMention" : "wikiEntityInline", attrs }],
  };
}
it.each(combinations)("converts old $kind/$display to the normalized complete model", ({ kind, display }) => {
  const input = entity(kind, display);
  const expected = entity(kind, display === "mention" && kind !== "user" ? "inline" : display);
  const source = ":::wiki " + JSON.stringify(input);
  const result = convertLegacyMarkdown(source);
  expect(result.status).toBe("converted");
  expect(result.content).not.toBe(source);
  expect(parseWikiMarkdown(editor, result.content).toJSON()).toEqual(
    editor.schema.nodeFromJSON({ type: "doc", content: [expected] }).toJSON(),
  );
  expect(convertLegacyMarkdown(result.content)).toEqual({ status: "unchanged", content: result.content });
});
it("preserves source prefix bytes and rich atom marks without touching the supplied original", () => {
  const prefix = "\uFEFF---\r\n# original\r\ncustom: original\r\ntags: []\r\n---\r\n";
  const node = {
    type: "paragraph",
    attrs: { textAlign: "center" },
    content: [
      { type: "wikiEntityMention", attrs: { kind: "task", id: "t1" }, marks: [{ type: "bold" }, { type: "italic" }] },
    ],
  };
  const original = prefix + ":::wiki " + JSON.stringify(node) + "\r\n";
  const result = convertLegacyMarkdown(original);
  expect(result.status).toBe("converted");
  expect(splitWikiSource(result.content).prefix).toBe(prefix);
  expect(result.content).toContain(":::wiki rich ");
  const normalized = { ...node, content: [{ ...node.content[0], type: "wikiEntityInline" }] };
  expect(parseWikiMarkdown(editor, splitWikiSource(result.content).body).toJSON()).toEqual(
    editor.schema.nodeFromJSON({ type: "doc", content: [normalized] }).toJSON(),
  );
  expect(original).toBe(prefix + ":::wiki " + JSON.stringify(node) + "\r\n");
});
it("preserves literal C examples, native labels, fences and block boundaries in legacy documents", () => {
  const source = [
    "# Before",
    "Literal [[task:example]] and @[user:example].",
    "[example [[task:t2]]](https://example.test)",
    "![image [[task:t2]]](https://example.test/image)",
    "~~~md\n:::wiki {bad example}\n~~~",
    ":::wiki " + JSON.stringify(entity("task", "card")),
    "- After",
  ].join("\n\n");
  const result = convertLegacyMarkdown(source);
  expect(result.status).toBe("converted");
  const doc = parseWikiMarkdown(editor, result.content);
  expect(taskOccurrences(doc)).toHaveLength(1);
  expect(doc.textContent).toContain("Literal [[task:example]] and @[user:example].");
  expect(doc.textContent).toContain(":::wiki {bad example}");
  expect(doc.child(0).type.name).toBe("heading");
  expect(doc.lastChild?.type.name).toBe("bulletList");
});
it.each(["[[task:t1]]", ':::wiki rich {"type":"paragraph"}', "~~~md\n:::wiki {bad}\n~~~", "Ordinary Markdown."])(
  "does not rewrite canonical or protected source %j",
  (source) => {
    expect(convertLegacyMarkdown(source)).toEqual({ status: "unchanged", content: source });
  },
);
it.each([
  ':::wiki {"type":"paragraph","unknown":true}',
  ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"bad.id"}}',
  ':::wiki {"type":"paragraph","content":[{"type":"text","text":"bad","marks":[{"type":"link","attrs":{"href":"javascript:bad"}}]}]}',
  ":::wiki {invalid}",
  '---\ntags: [\n---\n:::wiki {"type":"paragraph"}',
  ':::wiki syntax 2\n\n:::wiki {"type":"paragraph"}',
  ':::wiki rich {"type":"paragraph"}\n\n:::wiki {"type":"paragraph"}',
  '<b>unsafe</b>\n\n:::wiki {"type":"paragraph"}',
])("retains unsupported old input without partial conversion %j", (source) => {
  const result = convertLegacyMarkdown(source);
  expect(result).toMatchObject({ status: "unsupported", content: source });
  expect("code" in result && typeof result.code).toBe("string");
});

it("preserves nested callout/list/table models and attachment destinations", () => {
  const nodes = [
    {
      type: "wikiCallout",
      attrs: { blockId: "callout-stable" },
      content: [{ type: "paragraph", content: [{ type: "wikiEntityMention", attrs: { kind: "page", id: "p1" } }] }],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Cell" }] }] }],
        },
      ],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "Attachment",
          marks: [
            { type: "link", attrs: { href: "[asset](</api/plugins/wiki/projects/p1/pages/doc/assets/a1/download>)" } },
          ],
        },
      ],
    },
  ];
  const source = nodes.map((node) => ":::wiki " + JSON.stringify(node)).join("\n\n");
  const result = convertLegacyMarkdown(source);
  expect(result.status).toBe("converted");
  const expected: unknown = JSON.parse(
    JSON.stringify(nodes)
      .replace('"wikiEntityMention"', '"wikiEntityInline"')
      .replace(
        "[asset](</api/plugins/wiki/projects/p1/pages/doc/assets/a1/download>)",
        "/api/plugins/wiki/projects/p1/pages/doc/assets/a1/download",
      ),
  );
  expect(parseWikiMarkdown(editor, result.content).toJSON()).toEqual(
    editor.schema.nodeFromJSON({ type: "doc", content: expected }).toJSON(),
  );
});

it("does not write a canonical projection above the current source size limit", () => {
  const suffix = '\n\n:::wiki {"type":"paragraph"}';
  const literal = " [[task:literal]]".repeat(100);
  const source = "x".repeat(MAX_CONTENT_LENGTH - suffix.length - literal.length) + literal + suffix;
  expect(source.length).toBe(MAX_CONTENT_LENGTH);
  const result = convertLegacyMarkdown(source);
  expect(result.status).toBe("unsupported");
  expect(result.content).toBe(source);
});

it("does not lex unrelated deep native source and diagnoses a failing legacy document locally", () => {
  const native = "> ".repeat(10000) + "Example";
  expect(convertLegacyMarkdown(native)).toEqual({ status: "unchanged", content: native });
  const legacy = native + '\n\n:::wiki {"type":"paragraph"}';
  expect(convertLegacyMarkdown(legacy)).toMatchObject({
    status: "unsupported",
    content: legacy,
    code: "invalid_legacy",
  });
});
it.each([":::wiki syntax 9", ":::wiki []", ":::wiki nope"])(
  "diagnoses unknown standalone declarations without touching their original %s",
  (source) => {
    expect(convertLegacyMarkdown(source)).toMatchObject({
      status: "unsupported",
      content: source,
      code: "unknown_directive",
    });
    const protectedSource = "~~~md\n" + source + "\n~~~";
    expect(convertLegacyMarkdown(protectedSource)).toEqual({ status: "unchanged", content: protectedSource });
  },
);

it("recognizes old directives immediately after a plain BOM", () => {
  const source = '\uFEFF:::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t1"}}';
  const result = convertLegacyMarkdown(source);
  expect(result).toEqual({ status: "converted", content: "\uFEFF![[task:t1]]" });
});
