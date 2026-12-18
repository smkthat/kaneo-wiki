import { publishedTaskOccurrences } from "../src/shared/document/task-source.js";
import { createHash } from "node:crypto";
import { body, header, card } from "./task-fixture.js";
import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { taskOccurrences, taskRows } from "../src/domain/task-occurrences.js";
import { createWikiExtensions, parseWikiMarkdown } from "../src/shared/document/markdown.js";

it("counts the four native displays and joins split marked text in tree coordinates", () => {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  try {
    const attrs = { kind: "task", id: "z" };
    const link = { type: "wikiEntityLink", attrs };
    const doc = editor.schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "wikiEntityCard", attrs },
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "🧭" },
                { type: "wikiEntityMention", attrs },
                { type: "wikiEntityInline", attrs },
                { type: "text", text: "a", marks: [link] },
                { type: "text", text: "bc", marks: [link, { type: "bold" }] },
                { type: "wikiEntityMention", attrs: { kind: "user", id: "z" } },
                { type: "text", text: "WIKI-115" },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          content: [{ type: "text", text: ":::wiki example" }],
        },
      ],
    });
    doc.check();
    const ranges = taskOccurrences(doc);
    expect(ranges.map(({ taskId, from, to }) => [taskId, from, to])).toEqual([
      ["z", 0, 1],
      ["z", 5, 6],
      ["z", 6, 7],
      ["z", 7, 10],
    ]);
    expect(taskRows(["a", "z"], ranges)).toEqual([
      { taskId: "a", manual: true, count: 0 },
      { taskId: "z", manual: true, count: 4 },
    ]);
    expect(taskRows([], ranges)).toEqual([{ taskId: "z", manual: false, count: 4 }]);
  } finally {
    editor.destroy();
  }
});

it("keeps separate links apart across code without the same task mark", () => {
  const task = (id: string) => ({
    type: "wikiEntityLink",
    attrs: { kind: "task", id },
  });
  const code = { type: "code" };
  const source =
    ":::wiki " +
    JSON.stringify({
      type: "paragraph",
      content: [
        { type: "text", text: "Open ", marks: [task("a")] },
        { type: "text", text: "CLI", marks: [task("a"), code] },
        { type: "text", text: " now", marks: [task("a")] },
        { type: "text", text: "x", marks: [task("b"), code] },
        { type: "text", text: "Next", marks: [task("a")] },
        { type: "text", text: "x", marks: [code] },
        { type: "text", text: "End", marks: [task("a")] },
      ],
    });
  expect(publishedTaskOccurrences(source)).toEqual([
    { taskId: "a", from: 1, to: 13, atom: false },
    { taskId: "a", from: 14, to: 18, atom: false },
    { taskId: "a", from: 19, to: 22, atom: false },
  ]);
});

it("keeps the common WIKI-116 fixture and its independent tree coordinates stable", () => {
  const source = header + body;
  expect(createHash("sha256").update(source).digest("hex")).toBe(
    "258f80dd92f3252fd463242da8ea4bb88fad7c5eac1ee1991166d5f80b36f9a5",
  );
  expect(header.length).toBe(111);
  expect(body.slice(1045, 1122)).toBe(card);
  expect(source.slice(1156, 1233)).toBe(card);
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  try {
    const doc = parseWikiMarkdown(editor, body);
    const ranges = taskOccurrences(doc);
    expect(ranges.map((r) => [doc.nodeAt(r.from)?.type.name, r.taskId])).toEqual([
      ["wikiEntityCard", "fixture-task"],
      ["wikiEntityMention", "fixture-task"],
    ]);
    expect(taskRows(["fixture-task"], ranges)).toEqual([{ taskId: "fixture-task", manual: true, count: 2 }]);
  } finally {
    editor.destroy();
  }
});

it("derives only current, supported authored body references", () => {
  const expected = publishedTaskOccurrences(header + body);
  expect(expected.map((r) => r.taskId)).toEqual(["fixture-task", "fixture-task"]);
  expect(publishedTaskOccurrences(header.replace("tags: []", "tags: [longer]") + body)).toEqual(expected);
  for (const source of [
    header,
    header.replace("tags: []", "tags: 12") + body,
    "---\ntags: [\n---\n" + body,
    body + "\n\n<div>unsupported</div>",
  ]) {
    expect(taskRows(["fixture-task"], publishedTaskOccurrences(source))).toEqual([
      { taskId: "fixture-task", count: 0, manual: true },
    ]);
  }
});
