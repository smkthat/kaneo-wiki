// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, requiresMarkdownSource, serializeWikiMarkdown } from "./markdown.js";
import { taskOccurrences } from "../../domain/task-occurrences.js";

const marker = ":::wiki syntax 2\n\n";
let editor: Editor;
function open() {
  editor = new Editor({ element: null, extensions: createWikiExtensions() });
  return editor;
}
afterEach(() => editor?.destroy());

const cases = [
  ["@[user:u1]", "wikiEntityMention", "user", "u1"],
  ...["user", "task", "page", "project"].flatMap((kind) => [
    [`[[${kind}:id1]]`, "wikiEntityInline", kind, "id1"],
    [`[**Read** this](wiki:${kind}/id1)`, "wikiEntityLink", kind, "id1"],
    [`![[${kind}:id1]]{#block1}`, "wikiEntityCard", kind, "id1"],
  ]),
];

it.each(cases)("reads and prints C display %s", (source, type, kind, id) => {
  open();
  const doc = parseWikiMarkdown(editor, marker + source);
  const found: Record<string, unknown>[] = [];
  doc.descendants((node) => {
    if (node.type.name === type) found.push(node.attrs);
    for (const mark of node.marks) if (mark.type.name === type) found.push(mark.attrs);
  });
  expect(found.length).toBeGreaterThan(0);
  for (const attrs of found) expect(attrs).toMatchObject({ kind, id });
  const output = serializeWikiMarkdown(editor, doc);
  expect(output.startsWith(marker)).toBe(true);
  expect(parseWikiMarkdown(editor, output).eq(doc)).toBe(true);
});

it("keeps unchanged CRLF bytes while using C for all Markdown", () => {
  open();
  const source = ":::wiki syntax 2\r\n\r\nBefore @[user:u1].\r\n";
  expect(serializeWikiMarkdown(editor, parseWikiMarkdown(editor, source))).toBe(source);
  expect(taskOccurrences(parseWikiMarkdown(editor, "[[task:t1]]"))).toHaveLength(1);
});

it("writes compact entity paragraphs without falling back to whole-block JSON", () => {
  open();
  const doc = editor.schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Ask " },
          { type: "wikiEntityMention", attrs: { kind: "user", id: "u1" } },
          { type: "text", text: " about " },
          { type: "wikiEntityInline", attrs: { kind: "task", id: "t1" } },
        ],
      },
    ],
  });
  const output = serializeWikiMarkdown(editor, doc);
  expect(output).toBe("Ask @[user:u1] about [[task:t1]]");
  expect(parseWikiMarkdown(editor, output).eq(doc)).toBe(true);
});

it.each([
  "`[[task:t1]]`",
  "**`[[task:t1]]`**",
  "**text ![[task:t1]] end**",
  "~~~md\n@[user:u1]\n~~~",
  "    [[task:t1]]",
  "$[[task:t1]]$",
  "$$[[task:t1]]$$",
  "name@example.test @dana WIKI-1",
  "\\[\\[task:t1]]",
  "\\@[user:u1]",
  "[example [[task:t1]]](https://example.test)",
  "![example [[task:t1]]](https://example.test/image.png)",
  '[example [[task:t1]]](https://example.test "title )")',
  "&lbrack;&lbrack;task:t1]]",
  "@[user:u1](https://example.test)",
  "text ![[task:t1]] end",
])("does not bind protected or ordinary text %j", (source) => {
  open();
  const doc = parseWikiMarkdown(editor, marker + source);
  const entities: string[] = [];
  doc.descendants((node) => {
    if (node.type.name.startsWith("wikiEntity")) entities.push(node.type.name);
  });
  expect(entities).toEqual([]);
  expect(taskOccurrences(doc)).toEqual([]);
});

it.each([
  "@[task:t1]",
  "@[page:p1]",
  "@[project:p1]",
  "[[task:]]",
  "[[task:bad.id]]",
  "[[task:t1|alias]]",
  "[x](wiki:task/t1?extra=1)",
  '[x](wiki:task/t1 "title")',
  "[x](wiki:unknown/id)",
  "<span>[[task:t1]]</span>",
])("retains unsupported reserved input in source mode %j", (source) => {
  open();
  expect(requiresMarkdownSource(marker + source)).toBe(true);
});

it.each([
  ...["**", "*", "~~", "***"].flatMap((mark) => [`${mark}[[task:t1]]${mark}`, `${mark}@[user:u1]${mark}`]),
  "> **text [[task:t1]]**",
  "- *@[user:u1]*",
])("keeps marked inline atoms in source mode instead of dropping formatting %j", (source) => {
  expect(requiresMarkdownSource(source)).toBe(true);
  expect(requiresMarkdownSource(marker + source)).toBe(true);
});

it("preserves supported atomic marks through the explicit rich fallback", () => {
  open();
  const doc = editor.schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "wikiEntityInline",
            attrs: { kind: "task", id: "t1" },
            marks: [{ type: "bold" }, { type: "italic" }],
          },
        ],
      },
    ],
  });
  const output = serializeWikiMarkdown(editor, doc);
  expect(output).toContain(":::wiki rich ");
  expect(parseWikiMarkdown(editor, output).toJSON()).toEqual(doc.toJSON());
});

it("keeps rich blocks and supported user mentions without changing their models", () => {
  open();
  const doc = editor.schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "wikiEntityMention", attrs: { kind: "user", id: "u1" } }] },
      {
        type: "wikiCallout",
        attrs: { blockId: "stable" },
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Keep",
                marks: [{ type: "textStyle", attrs: { color: "#abc", fontSize: "18px" } }],
              },
            ],
          },
        ],
      },
    ],
  });
  const output = serializeWikiMarkdown(editor, doc);
  expect(output).toContain(":::wiki rich {");
  expect(output).not.toContain("@[task:");
  expect(parseWikiMarkdown(editor, output).eq(doc)).toBe(true);
  expect(taskOccurrences(doc)).toHaveLength(0);
});

it("counts links across marks once but excludes a completely code label", () => {
  open();
  const doc = parseWikiMarkdown(editor, marker + "[**Read** `file`](wiki:task/t1) and [`code`](wiki:task/t1)");
  expect(taskOccurrences(doc)).toHaveLength(1);
});

it("keeps refs in lists, quotes and tables while honoring card block boundaries", () => {
  open();
  const source =
    marker + "> [[task:t1]]\n\n- Item\n  - [[task:t1]]\n\n| Ref |\n| --- |\n| [[task:t1]] |\n\n![[task:t1]]{#stable}";
  const doc = parseWikiMarkdown(editor, source);
  expect(taskOccurrences(doc)).toHaveLength(4);
  expect(doc.lastChild?.attrs.blockId).toBe("stable");
  expect(parseWikiMarkdown(editor, serializeWikiMarkdown(editor, doc)).eq(doc)).toBe(true);
});

it.each([
  "text ![[task:t1]]",
  "a![[task:t1]]",
  "text\n![[task:t1]]",
  "\\![[task:t1]]",
  "text \\![[task:t1]]",
  "`![[task:t1]]`",
  "``![[task:t1]]``",
  "`prefix ![[task:t1]] suffix`",
])("preserves the complete native model of card-like inline content %j", (source) => {
  open();
  const expected = parseWikiMarkdown(editor, source);
  const actual = parseWikiMarkdown(editor, marker + source);
  expect(actual.toJSON()).toEqual(expected.toJSON());
  expect(taskOccurrences(actual)).toEqual([]);
  const edited = actual.type.create(null, [
    ...actual.content.content,
    editor.schema.node("paragraph", null, editor.schema.text("later edit")),
  ]);
  expect(parseWikiMarkdown(editor, serializeWikiMarkdown(editor, edited)).eq(edited)).toBe(true);
});

it.each(["![[task:t1]]", "> ![[task:t1]]", "- Item\n\n  ![[task:t1]]", "![[task:t1]]\r\n\r\nText"])(
  "keeps positive root/container card boundaries %j",
  (source) => {
    open();
    const doc = parseWikiMarkdown(editor, marker + source);
    expect(taskOccurrences(doc)).toHaveLength(1);
    expect(parseWikiMarkdown(editor, serializeWikiMarkdown(editor, doc)).eq(doc)).toBe(true);
  },
);

it("keeps a card requiring a missing list paragraph in source mode instead of repairing the schema", () => {
  open();
  expect(requiresMarkdownSource(marker + "- ![[task:t1]]")).toBe(true);
});

it("preserves native links and images with card-like label text", () => {
  open();
  const label = "label ![[task:t1]]";
  const linked = parseWikiMarkdown(editor, marker + `[${label}](https://example.test)`);
  expect(linked.toJSON()).toEqual(
    editor.schema
      .node(
        "doc",
        null,
        editor.schema.node(
          "paragraph",
          null,
          editor.schema.text(label, [editor.schema.mark("link", { href: "https://example.test" })]),
        ),
      )
      .toJSON(),
  );
  expect(taskOccurrences(linked)).toEqual([]);
  const image = parseWikiMarkdown(editor, marker + `![${label}](https://example.test/image)`);
  expect(image.toJSON()).toEqual(
    editor.schema
      .node("doc", null, editor.schema.node("image", { src: "https://example.test/image", alt: label }))
      .toJSON(),
  );
  expect(taskOccurrences(image)).toEqual([]);
});

it.each(["]", "[", "x ] y", "x [ y", "x ` ] y"])(
  "protects C-looking text after code brackets in native labels %j",
  (code) => {
    open();
    const ticks = code.includes("`") ? "``" : "`";
    const label = `a ${ticks}${code}${ticks} [[task:t1]]`;
    const linked = parseWikiMarkdown(editor, marker + `[${label}](https://example.test)`);
    const expected = editor.schema.node(
      "doc",
      null,
      editor.schema.node("paragraph", null, [
        editor.schema.text("a ", [editor.schema.mark("link", { href: "https://example.test" })]),
        editor.schema.text(code, [
          editor.schema.mark("link", { href: "https://example.test" }),
          editor.schema.mark("code"),
        ]),
        editor.schema.text(" [[task:t1]]", [editor.schema.mark("link", { href: "https://example.test" })]),
      ]),
    );
    expect(linked.toJSON()).toEqual(expected.toJSON());
    expect(taskOccurrences(linked)).toEqual([]);
    const image = parseWikiMarkdown(editor, marker + `![${label}](https://example.test/image)`);
    expect(image.toJSON()).toEqual(
      editor.schema
        .node("doc", null, editor.schema.node("image", { src: "https://example.test/image", alt: label }))
        .toJSON(),
    );
    expect(taskOccurrences(image)).toEqual([]);
  },
);
