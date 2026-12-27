// @vitest-environment jsdom
/** Verify localized task finder navigation without changing the document or editor selection. */
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { translate } from "./translate.js";
import { setupEditorView, Draft } from "./wiki-editor-fixture.js";

const fixture = setupEditorView();

it("updates the finder while typing without scrolling back to the match", async () => {
  const { TaskFinder } = await import("../src/web/components/materials/task-finder.js");
  const card = {
    type: "wikiEntityCard",
    attrs: { kind: "task", id: "a" },
  };
  const draft = <Draft original={`:::wiki rich ${JSON.stringify(card)}\n\nEnd`} onChange={vi.fn()} />;
  await act(async () => fixture.root.render(draft));
  const editor = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content")?.editor;
  if (!editor) throw new Error("Missing editor");
  const close = vi.fn();
  const finder = <TaskFinder editor={editor} taskId="a" check={async () => true} onClose={close} />;
  const openFinder = () =>
    act(async () =>
      fixture.root.render(
        <>
          {draft}
          {finder}
        </>,
      ),
    );
  await openFinder();
  const match = fixture.host.querySelector<HTMLElement>(".wiki-task-match");
  if (!match) throw new Error("Missing match");
  const scroll = vi.fn();
  match.scrollIntoView = scroll;
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
  });
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size, card);
  });
  expect(fixture.host.querySelector(".wiki-task-match")).toBe(match);
  expect(fixture.host.querySelector(".wiki-task-finder [role=status]")?.textContent).toBe("1 of 2");
  expect(scroll).not.toHaveBeenCalled();
  await act(async () => fixture.root.render(draft));
  await openFinder();
  expect(scroll).toHaveBeenCalledOnce();
  await act(async () => {
    editor.view.focus();
    editor.commands.setContent("<p>Replaced both mentions</p>");
  });
  expect(close).toHaveBeenCalledWith("empty");
});

it.each(["en-US", "ru-RU"] as const)(
  "cycles in the typed reader and editor without changing selection or source (%s)",
  async (lang) => {
    fixture.locale = lang;
    const { TaskFinder } = await import("../src/web/components/materials/task-finder.js");
    const attrs = { kind: "task", id: "a" };
    const source =
      "---\ntags: [QA]\n---\n" +
      ["wikiEntityCard", "wikiEntityCard"]
        .map((type) => ":::wiki rich " + JSON.stringify({ type, attrs }))
        .join("\n\n");
    for (const editable of [false, true]) {
      let editor: Editor | null = null;
      const changed = vi.fn(),
        closed = vi.fn();
      const onEditor = (value: Editor | null) => {
        editor = value;
      };
      const check = vi.fn().mockResolvedValue(true);
      const view = (surface?: Editor) => (
        <>
          <WikiEditor editable={editable} value={source} onChange={changed} onEditor={onEditor} />
          {surface && <TaskFinder editor={surface} taskId="a" check={check} onClose={closed} />}
        </>
      );
      await act(async () => fixture.root.render(view()));
      const surface = editor as Editor | null;
      if (!surface) throw new Error("Missing editor");
      if (editable) {
        await act(async () => {
          surface.commands.insertContentAt(0, "<p>Unsaved</p>");
        });
        changed.mockClear();
      }
      const doc = surface.state.doc,
        selection = surface.state.selection;
      await act(async () => fixture.root.render(view(surface)));
      /** Locate the current control by its localized accessible name. */
      const control = (key: "taskMatchPrevious" | "taskMatchNext" | "close") => {
        const label = translate(lang)(key);
        const button = fixture.host.querySelector<HTMLButtonElement>(`.wiki-task-finder button[aria-label="${label}"]`);
        if (!button) throw new Error(`Missing task finder control: ${label}`);
        return button;
      };
      const position = () => fixture.host.querySelector(".wiki-task-finder [role=status]")?.textContent;
      const first = translate(lang)("taskMatchPosition", {
        current: 1,
        total: 2,
      });
      const second = translate(lang)("taskMatchPosition", {
        current: 2,
        total: 2,
      });
      expect(position()).toBe(first);
      expect(document.activeElement).toBe(control("close"));
      expect(fixture.host.querySelectorAll(".wiki-task-match")).toHaveLength(1);
      await act(async () => control("taskMatchPrevious").click());
      expect(position()).toBe(second);
      await act(async () => control("taskMatchNext").click());
      expect(position()).toBe(first);
      expect(check).toHaveBeenCalledTimes(2);
      expect(surface.state.doc).toBe(doc);
      expect(surface.state.selection.eq(selection)).toBe(true);
      expect(changed).not.toHaveBeenCalled();
      const popup = document.createElement("div");
      popup.setAttribute("role", "dialog");
      document.body.append(popup);
      await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      expect(closed).not.toHaveBeenCalled();
      popup.hidden = true;
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      expect(closed).toHaveBeenCalledTimes(1);
      popup.remove();
      await act(async () => fixture.root.render(null));
    }
  },
);
