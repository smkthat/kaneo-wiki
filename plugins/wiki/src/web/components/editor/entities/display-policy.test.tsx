// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { expect, it, onTestFinished } from "vitest";
import { createEntitySchema, entityKinds, entityNames } from "../../../../shared/document/entities/schema.js";
import { applyEntity, switchEntityDisplay } from "./commands.js";
import { EntityPickerExtension, entityPickerKey } from "./picker-state.js";
import { choices } from "../block-choices.js";

function editor(content: object = { type: "doc", content: [{ type: "paragraph" }] }) {
  const instance = new Editor({ extensions: [StarterKit, ...createEntitySchema(), EntityPickerExtension], content });
  onTestFinished(() => instance.destroy());
  return instance;
}

it("opens the block-menu Mention action with user kind and Mention display", () => {
  const current = editor();
  choices({ editor: current, panel: () => {} }, "insert")
    .find((choice) => choice.key === "editorMention")
    ?.run();
  expect(entityPickerKey.getState(current.state)?.request).toMatchObject({
    mode: "insert",
    kind: "user",
    display: "mention",
  });
});

it("creates thirteen combinations and rejects all new non-user mentions atomically", () => {
  let count = 0;
  for (const kind of entityKinds)
    for (const display of ["mention", "inline", "link", "card"] as const) {
      const current = editor();
      const before = current.state.doc;
      const allowed = display !== "mention" || kind === "user";
      expect(applyEntity(current, { from: 1, to: 1 }, { kind, id: "synthetic" }, display)).toBe(allowed);
      if (allowed) count++;
      expect(current.state.doc.eq(before)).toBe(!allowed);
    }
  expect(count).toBe(13);
});

it.each(["page", "task", "project"] as const)("keeps a legacy %s Mention until an explicit inline change", (kind) => {
  const reference = { kind, id: "LegacyID" };
  const current = editor({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Before " },
          { type: entityNames.mention, attrs: reference },
          { type: "text", text: " after" },
        ],
      },
    ],
  });
  expect(current.state.doc.firstChild?.child(1).type.name).toBe(entityNames.mention);
  expect(switchEntityDisplay(current, { from: 8, to: 9 }, reference, "mention", "inline")).toBe(true);
  expect(current.state.doc.firstChild?.child(1).attrs).toEqual(reference);
  expect(current.state.doc.firstChild?.child(0).text).toBe("Before ");
  expect(current.state.doc.firstChild?.child(2).text).toBe(" after");
  const before = current.state.doc;
  expect(switchEntityDisplay(current, { from: 8, to: 9 }, reference, "inline", "mention")).toBe(false);
  expect(current.state.doc).toBe(before);
});
