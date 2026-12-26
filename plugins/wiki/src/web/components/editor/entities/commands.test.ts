// @vitest-environment jsdom
/** Reject editor commands that would rely on absent schema entries without touching the draft. */
import { Editor, Mark, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { expect, it, onTestFinished } from "vitest";
import { createEntitySchema, entityNames } from "../../../../shared/document/entities/schema.js";
import { actOnBlock } from "../block-commands.js";
import { applyEntity, entityMarkRange, switchEntityDisplay } from "./commands.js";

const task = { kind: "task", id: "task-1" } as const;
const range = { from: 1, to: 5 };

it.each(["link", "inline", "mention", "card"] as const)("preserves the selection when %s is unavailable", (display) => {
  const editor = new Editor({ extensions: [StarterKit], content: "<p>Text</p>" });
  onTestFinished(() => editor.destroy());
  editor.commands.setTextSelection(range);
  const original = editor.state.doc;
  expect(applyEntity(editor, range, task, display)).toBe(false);
  expect(entityMarkRange(editor, 2, task)).toBeUndefined();
  expect(editor.state.doc).toBe(original);
  expect(editor.state.selection).toMatchObject(range);
});

/** Mount a heading and a Wiki card without the paragraph required to wrap an inline replacement. */
function headingEditor() {
  const editor = new Editor({
    extensions: [
      Node.create({ name: "doc", topNode: true, content: "block+" }),
      Node.create({ name: "text", group: "inline" }),
      Node.create({ name: "heading", group: "block", content: "inline*", renderHTML: () => ["h2", 0] }),
      Mark.create({ name: "link" }),
      ...createEntitySchema(),
    ],
    content: {
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "Text" }] },
        { type: entityNames.card, attrs: task },
      ],
    },
  });
  onTestFinished(() => editor.destroy());
  return editor;
}

it.each(["link", "inline", "mention"] as const)("keeps a card if %s has no paragraph wrapper", (display) => {
  const editor = headingEditor();
  const original = editor.state.doc;
  expect(switchEntityDisplay(editor, { from: 6, to: 7 }, task, "card", display)).toBe(false);
  expect(editor.state.doc).toBe(original);
});

it("keeps the final card without a trailing paragraph type but allows inline replacements in a heading", () => {
  const editor = headingEditor();
  const original = editor.state.doc;
  expect(applyEntity(editor, { from: 6, to: 7 }, { ...task, id: "another" }, "card")).toBe(false);
  expect(editor.state.doc).toBe(original);
  expect(applyEntity(editor, range, task, "inline")).toBe(true);
  expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe(entityNames.inline);
});

it("refuses insertion below a heading without a paragraph and still allows duplication", () => {
  const editor = headingEditor();
  const original = editor.state.doc;
  expect(actOnBlock(editor, 0, "below")).toBe(false);
  expect(editor.state.doc).toBe(original);
  expect(actOnBlock(editor, 0, "duplicate")).toBe(true);
  expect(editor.state.doc.childCount).toBe(3);
});
