// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { createWikiExtensions } from "../src/shared/document/markdown.js";
import { it, expect, vi } from "vitest";
import { TaskFinder } from "../src/web/components/materials/task-finder.js";
import { createEntitySchema } from "../src/shared/document/entities/schema.js";
import { translate } from "./translate.js";

it.each([true, false])(
  "reveals nested results without editing or stealing finder focus (editable %s)",
  async (editable) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
      ui: { Button: "button" },
      useT: () => translate("en-US"),
    });
    const item = '<p><span data-wiki-entity="wikiEntityInline" data-kind="task" data-id="t"></span></p>';
    const details = (body: string) =>
      `<details><summary>More</summary><div data-type="detailsContent">${body}</div></details>`;
    const host = document.createElement("div"),
      mount = document.createElement("div");
    document.body.append(mount, host);
    const editor = new Editor({
      element: mount,
      editable,
      extensions: createWikiExtensions(undefined, {
        interactive: editable,
        collaborative: editable,
      }),
      content: item + details(details(item)),
    });
    const original = editor.getJSON();
    const root = createRoot(host),
      close = vi.fn(),
      update = vi.fn();
    editor.on("update", update);
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    try {
      expect(mount.querySelectorAll("[hidden]")).toHaveLength(2);
      await act(async () =>
        root.render(<TaskFinder editor={editor} taskId="t" check={async () => true} onClose={close} />),
      );
      const next = host.querySelector<HTMLButtonElement>('[aria-label="Next occurrence"]');
      if (!next) throw new Error("Missing next occurrence");
      next.focus();
      for (const position of [2, 1]) {
        await act(async () => next.click());
        await nextFrame();
        expect(host.querySelector('[role="status"]')?.textContent).toBe(position + " of 2");
        const match = mount.querySelector(".wiki-task-match");
        expect(match).not.toBeNull();
        expect(match?.closest("[hidden]")).toBeNull();
        expect(document.activeElement).toBe(next);
      }
      next.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(close).toHaveBeenCalledOnce();
      expect(editor.getJSON()).toEqual(original);
      expect(update).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      editor.destroy();
      mount.remove();
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);

it("gives a native modal and the focused label picker their Escape before closing the finder", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button" },
    useT: () => translate("en-US"),
  });
  const editor = new Editor({
    extensions: [StarterKit, ...createEntitySchema()],
    content: '<p><span data-wiki-entity="wikiEntityInline" data-kind="task" data-id="t"></span></p>',
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    close = vi.fn();
  const pressEscape = (el: Element) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  try {
    await act(async () =>
      root.render(
        <>
          <TaskFinder editor={editor} taskId="t" check={async () => true} onClose={close} />
          <dialog open>
            <button type="button">Cancel</button>
          </dialog>
          <div className="wiki-label-editor">
            <input />
            <div className="wiki-label-options" />
          </div>
        </>,
      ),
    );
    const popup = host.querySelector("dialog");
    const cancel = popup?.querySelector("button");
    const input = host.querySelector("input");
    const button = host.querySelector(".wiki-task-finder button");
    if (!popup || !cancel || !input || !button) throw new Error("Missing Escape controls");
    pressEscape(cancel);
    expect(close).not.toHaveBeenCalled();
    popup.open = false;
    input.focus();
    pressEscape(input);
    expect(close).not.toHaveBeenCalled();
    pressEscape(button);
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    editor.destroy();
    host.remove();
    vi.unstubAllGlobals();
  }
});
