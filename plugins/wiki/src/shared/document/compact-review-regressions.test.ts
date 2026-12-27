// @vitest-environment jsdom
/** Reproduce the independent review's native-boundary, formatting and adjacency defects. */
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, requiresMarkdownSource, serializeWikiMarkdown } from "./markdown.js";
import { taskOccurrences } from "../../domain/task-occurrences.js";
let editor: Editor | undefined;
/** Open an isolated schema and current C codec for one regression. */
function open() {
  return (editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  }));
}
afterEach(() => editor?.destroy());
it.each(["[[task:t1]]", "[test] [[task:t1]]"])("keeps complete native link/image labels literal %s", (label) => {
  const instance = open();
  for (const image of [false, true]) {
    const source = `${image ? "!" : ""}[${label}](https://example.test/a)`;
    const doc = parseWikiMarkdown(instance, source);
    const expected = instance.schema.node(
      "doc",
      null,
      image
        ? instance.schema.node("image", { src: "https://example.test/a", alt: label })
        : instance.schema.node(
            "paragraph",
            null,
            instance.schema.text(label, [instance.schema.mark("link", { href: "https://example.test/a" })]),
          ),
    );
    expect(doc.toJSON()).toEqual(expected.toJSON());
    expect(taskOccurrences(doc)).toEqual([]);
    const edited = doc.type.create(null, [
      ...doc.content.content,
      instance.schema.node("paragraph", null, instance.schema.text("Unrelated edit")),
    ]);
    expect(parseWikiMarkdown(instance, serializeWikiMarkdown(instance, edited)).eq(edited)).toBe(true);
  }
});
it.each(["[[task:t1]]", "@[user:u1]"])(
  "keeps unsupported highlight atoms source-only and rich highlight lossless %s",
  (atom) => {
    const instance = open();
    for (const source of [`==${atom}==`, `Before ==${atom}== after`]) expect(requiresMarkdownSource(source)).toBe(true);
    const type = atom.startsWith("@") ? "wikiEntityMention" : "wikiEntityInline";
    const doc = instance.schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type,
              attrs: {
                kind: type === "wikiEntityMention" ? "user" : "task",
                id: type === "wikiEntityMention" ? "u1" : "t1",
              },
              marks: [{ type: "highlight" }],
            },
          ],
        },
      ],
    });
    const source = serializeWikiMarkdown(instance, doc);
    expect(source).toContain(":::wiki rich ");
    expect(parseWikiMarkdown(instance, source).eq(doc)).toBe(true);
    const edited = doc.type.create(null, [
      ...doc.content.content,
      instance.schema.node("paragraph", null, instance.schema.text("Later edit")),
    ]);
    expect(parseWikiMarkdown(instance, serializeWikiMarkdown(instance, edited)).eq(edited)).toBe(true);
  },
);
it.each([
  ["[[task:t1]][[task:t2]]", ["t1", "t2"]],
  ["@[user:u1][[task:t1]]", ["u1", "t1"]],
  ["@[user:u1] [[task:t1]]", ["u1", "t1"]],
  ["[[task:t1]][label](https://example.test/a)", ["t1"]],
])("preserves every adjacent atom and a following native link %s", (source, ids) => {
  const instance = open(),
    doc = parseWikiMarkdown(instance, source as string),
    found: string[] = [];
  doc.descendants((node) => {
    if (node.type.name === "wikiEntityInline" || node.type.name === "wikiEntityMention") found.push(node.attrs.id);
  });
  expect(found).toEqual(ids);
  const edited = doc.type.create(null, [
    ...doc.content.content,
    instance.schema.node("paragraph", null, instance.schema.text("Later")),
  ]);
  expect(parseWikiMarkdown(instance, serializeWikiMarkdown(instance, edited)).eq(edited)).toBe(true);
});
it("retains positive standalone inline and card semantics", () => {
  const instance = open();
  for (const source of ["[[task:t1]]", "![[task:t1]]"])
    expect(taskOccurrences(parseWikiMarkdown(instance, source))).toHaveLength(1);
});
