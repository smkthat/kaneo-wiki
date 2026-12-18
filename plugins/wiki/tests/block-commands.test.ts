// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import { actOnBlock, insertionQuery } from "../src/web/editor/block-commands.js";
import { createWikiExtensions } from "../src/shared/document/markdown.js";

let editor: Editor;
function open(content: string) {
  editor = new Editor({
    extensions: createWikiExtensions(),
    content,
    contentType: "markdown",
  });
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  return editor;
}
afterEach(() => editor?.destroy());

it("recognizes both insertion keys but leaves paths, code and ordinary text alone", () => {
  const e = open("Intro\n\n/tabl");
  expect(insertionQuery(e.state)).toMatchObject({
    query: "tabl",
    from: 8,
    to: 13,
  });
  e.commands.insertContent("e");
  expect(insertionQuery(e.state)?.query).toBe("table");
  e.commands.setContent("<p>\\heading 2</p>");
  e.commands.setTextSelection(e.state.doc.content.size - 1);
  expect(insertionQuery(e.state)?.query).toBe("heading 2");
  for (const html of ["<p>Text /here</p>", "<p>/usr/bin</p>", "<pre><code>/code</code></pre>"]) {
    e.commands.setContent(html);
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    expect(insertionQuery(e.state)).toBeNull();
  }
});

it("moves and duplicates whole blocks without losing marks and supports undo", () => {
  const e = open("**First**\n\n## Second");
  expect(actOnBlock(e, 0, "up")).toBe(false);
  expect(actOnBlock(e, 0, "down")).toBe(true);
  expect(e.state.doc.firstChild?.type.name).toBe("heading");
  expect(e.state.doc.lastChild?.firstChild?.marks[0]?.type.name).toBe("bold");
  expect(actOnBlock(e, 0, "duplicate")).toBe(true);
  expect(e.state.doc.childCount).toBe(3);
  expect(actOnBlock(e, 0, "delete")).toBe(true);
  expect(e.state.doc.childCount).toBe(2);
  expect(actOnBlock(e, 0, "below")).toBe(true);
  expect(e.state.selection.$from.parent.textContent).toBe("");
  expect(e.commands.undo()).toBe(true);
  expect(e.state.doc.childCount).toBe(2);
});

it("keeps a valid editable paragraph after removing the last block", () => {
  const e = open("Last");
  expect(actOnBlock(e, 0, "delete")).toBe(true);
  expect(e.isEmpty).toBe(true);
  e.state.doc.check();
  expect(actOnBlock(e, 700, "down")).toBe(false);
});
