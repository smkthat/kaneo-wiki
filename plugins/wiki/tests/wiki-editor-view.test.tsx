// @vitest-environment jsdom
/** Check Markdown round trips, editor controls and reader behavior in the mounted view. */
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { splitWikiSource } from "../src/domain/source-body.js";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { translate } from "./translate.js";
import { setupEditorView, Draft } from "./wiki-editor-fixture.js";

const fixture = setupEditorView();

it.each([
  ["", "***\n\nversion: 1\n\n***\n\nBody"],
  ["\uFEFF", "___\n\nBody"],
  ["\uFEFF---\r\nversion: 2\r\n---\r\n", "---\n\nBody"],
])("reopens the visual edit with its prefix and rule blocks (%j, %j)", async (prefix, body) => {
  const changed = vi.fn();
  const render = (value: string) =>
    act(async () => fixture.root.render(<WikiEditor editable value={value} onChange={changed} />));
  await render(prefix + body);
  const surface = () => fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  const editor = surface()?.editor;
  if (!editor) throw new Error("Missing visual editor");
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
  });
  const expected = editor.state.doc;
  expect(expected.lastChild?.textContent).toBe("Body!");
  const saved = changed.mock.lastCall?.[0];
  expect(splitWikiSource(saved).prefix).toBe(prefix);

  await render("Another page");
  expect(surface()?.textContent).toBe("Another page");
  await render(saved);
  expect(surface()?.editor.state.doc.eq(expected)).toBe(true);
});

it("keeps an ambiguous legacy opening in the Markdown field", async () => {
  const value = "---\n\nBody without a closing delimiter";
  const onChange = vi.fn();
  await act(async () => fixture.root.render(<WikiEditor editable value={value} onChange={onChange} />));
  expect(fixture.host.querySelector("textarea")?.value).toBe(value);
  expect(fixture.host.querySelector(".wiki-editor-content")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it("filters blocks from the keyboard and converts the current paragraph", async () => {
  await act(async () => fixture.root.render(<Draft original="" onChange={vi.fn()} />));
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  await act(async () => {
    surface.editor.view.focus();
    surface.editor.commands.insertContent("\\heading");
  });
  expect(document.querySelectorAll(".wiki-block-list button")).toHaveLength(5);
  for (const key of ["ArrowDown", "Enter"]) {
    await act(async () => {
      surface.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  }
  expect(surface.querySelector("h3")?.textContent).toBe("");
  expect(document.querySelector(".wiki-block-list")).toBeNull();
});

it("renders disabled Kaneo checkboxes for readers, including nested items", async () => {
  const value = "- [x] Release\n  - [ ] Проверить сборку\n- [ ] Сообщить команде";
  const changed = vi.fn();
  await act(async () => fixture.root.render(<WikiEditor editable={false} value={value} onChange={changed} />));
  const boxes = fixture.host.querySelectorAll<HTMLElement>(
    'li[data-type="taskItem"] > .kaneo-task-item-checkbox > [data-slot="checkbox"][role="checkbox"]',
  );
  expect(boxes).toHaveLength(3);
  expect(Array.from(boxes, (box) => box.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
  const [release, nested] = boxes;
  if (!release || !nested) throw new Error("Missing parent or nested checkbox");
  expect(nested.closest("ul ul")).not.toBeNull();
  expect(release.getAttribute("aria-label")).toBe("Task item checkbox for Release");
  for (const box of boxes) {
    expect(box.hasAttribute("data-disabled")).toBe(true);
    await act(async () => box.click());
  }
  expect(release.getAttribute("aria-checked")).toBe("true");
  expect(changed).not.toHaveBeenCalled();
});

it("toggles a Kaneo checkbox and reopens the corresponding Markdown", async () => {
  const changed = vi.fn();
  const original = "- [x] Ready\n- [ ] Notify the team";
  await act(async () => fixture.root.render(<Draft original={original} onChange={changed} />));
  const checkbox = () =>
    fixture.host.querySelector<HTMLElement>('[role="checkbox"][aria-label="Task item checkbox for Notify the team"]');
  expect(checkbox()).toBeTruthy();
  await act(async () => checkbox()?.click());
  const saved = "- [x] Ready\n- [x] Notify the team";
  expect(changed).toHaveBeenLastCalledWith(saved);
  await act(async () => fixture.root.render(<WikiEditor editable={false} value={saved} />));
  expect(checkbox()?.getAttribute("aria-checked")).toBe("true");
});

it("switches the language of node controls without modifying the draft", async () => {
  const original = [
    "- [ ] Pending",
    ':::wiki rich {"type":"wikiCallout","content":[{"type":"paragraph"}]}',
    ':::wiki rich {"type":"details","content":[{"type":"detailsSummary","content":[{"type":"text","text":"Summary"}]},{"type":"detailsContent","content":[{"type":"paragraph"}]}]}',
  ].join("\n\n");
  const onChange = vi.fn();
  const render = () => act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  await render();
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const { editor } = surface;
  const originalDoc = editor.state.doc;
  const toggle = surface.querySelector<HTMLButtonElement>('[data-type="details"] > button');
  await act(async () => toggle?.click());
  expect(toggle?.parentElement?.classList.contains("is-open")).toBe(true);
  expect(surface.querySelector("aside")?.getAttribute("aria-label")).toBe("Note");
  fixture.locale = "ru-RU";
  const t = translate(fixture.locale);
  await render();
  expect(surface.editor).toBe(editor);
  expect(editor.state.doc).toBe(originalDoc);
  expect(surface.getAttribute("aria-label")).toBe(t("editorContent"));
  expect(surface.querySelector("aside")?.getAttribute("aria-label")).toBe(t("editorNote"));
  expect(surface.querySelector('[role="checkbox"]')?.getAttribute("aria-label")).toBe(
    t("editorTaskCheckboxTitle", { title: "Pending" }),
  );
  expect(surface.contains(toggle)).toBe(true);
  expect(toggle?.getAttribute("aria-label")).toBe(t("editorCollapseDetails"));
  await act(async () => toggle?.click());
  expect(toggle?.getAttribute("aria-label")).toBe(t("editorExpandDetails"));
  await act(async () => toggle?.click());
  expect(toggle?.getAttribute("aria-label")).toBe(t("editorCollapseDetails"));
  expect(fixture.host.textContent).toContain(t("editorToolbarShortcut"));
  await act(async () => fixture.tabs().source.click());
  expect(fixture.host.querySelector("textarea")?.value).toBe(original);
  expect(onChange).not.toHaveBeenCalled();
});

it("uses Russian labels and English aliases for the same slash command", async () => {
  const render = () => act(async () => fixture.root.render(<WikiEditor editable value="" />));
  await render();
  fixture.locale = "ru-RU";
  const t = translate(fixture.locale);
  await render();
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  expect(surface.querySelector("[data-placeholder]")?.getAttribute("data-placeholder")).toBe(t("editorPlaceholder"));
  for (const query of ["heading 3", t("editorBlockHeading3").toLowerCase()]) {
    await act(async () => {
      surface.editor.view.focus();
      surface.editor.commands.selectAll();
      surface.editor.commands.insertContent(`/${query}`);
    });
    const choices = document.querySelectorAll(".wiki-block-list button");
    expect(choices).toHaveLength(1);
    expect(choices[0]?.textContent).toBe(t("editorBlockHeading3"));
  }
  await act(async () => document.querySelector<HTMLButtonElement>(".wiki-block-list button")?.click());
  expect(surface.querySelector("h3")?.textContent).toBe("");
});

it("preserves formatting when opening the editor and undoing an edit", async () => {
  const original = "Résumé\n=========\n\nBody text\n";
  const onChange = vi.fn<(markdown: string) => void>();

  await act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  expect(fixture.host.querySelector("h1")?.textContent).toBe("Résumé");
  expect(onChange).not.toHaveBeenCalled();
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  expect(surface).not.toBeNull();
  if (!surface) throw new Error("Editor is not open");
  await act(async () => {
    surface.editor.commands.insertContentAt(1, "New ");
  });
  expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("New Résumé"));
  await act(async () => {
    surface.editor.commands.undo();
  });
  expect(onChange).toHaveBeenLastCalledWith(original);
});

it("displays legacy HTML markup as literal text in both access modes", async () => {
  const original = '# Page\n\n<kaneo-embed url="https://www.youtube.com/watch?v=abc123" mode="embed" />\n';
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<WikiEditor editable value={original} onChange={onChange} />));
  expect(fixture.host.querySelector("textarea")?.value).toBe(original);
  expect(fixture.host.querySelector("iframe, img, [contenteditable=true]")).toBeNull();
  await act(async () => fixture.root.render(<WikiEditor editable={false} value={original} />));
  expect(fixture.host.querySelector("pre")?.textContent).toBe(original);
  expect(fixture.host.querySelector("iframe, img, textarea")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it("opens a private attachment in one action in read mode", async () => {
  const path = "/api/plugins/wiki/projects/project-1/pages/page-1/assets/asset-1/download";
  const onAssetClick = vi.fn<(path: string) => void>();
  await act(async () =>
    fixture.root.render(<WikiEditor editable={false} value={`[File](${path})`} onAssetClick={onAssetClick} />),
  );
  const link = fixture.host.querySelector("a");
  expect(fixture.host.querySelector("[contenteditable=false]")).not.toBeNull();
  expect(link?.getAttribute("href")).toBe(path);
  expect(onAssetClick).not.toHaveBeenCalled();
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  link?.dispatchEvent(click);
  expect(onAssetClick).toHaveBeenCalledExactlyOnceWith(path);
  expect(click.defaultPrevented).toBe(true);
});

it("pastes clipboard text without embedding external HTML", async () => {
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<Draft original="Opening text" onChange={onChange} />));
  const surface = fixture.host.querySelector(".wiki-editor-content");
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", {
    value: {
      getData: (type: string) => {
        if (type === "text/plain") return "Text from the clipboard";
        if (type === "text/html") {
          return '<kaneo-embed url="https://www.youtube.com/watch?v=abc123" mode="embed" />';
        }
        return "";
      },
    },
  });
  await act(async () => {
    surface?.dispatchEvent(paste);
  });
  expect(paste.defaultPrevented).toBe(true);
  expect(surface?.textContent).toContain("Text from the clipboard");
  expect(fixture.host.querySelector("iframe, img, kaneo-embed")).toBeNull();
  expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("Text from the clipboard"));
});

it("keeps a block without an ID byte-identical across visual and source tabs", async () => {
  const original = ':::wiki rich {"type":"wikiCallout","content":[{"type":"paragraph"}]}';
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
  const { visual, source } = fixture.tabs();
  await act(async () => source.click());
  expect(fixture.host.querySelector("textarea")?.value).toBe(original);
  await act(async () => visual.click());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
  expect(onChange).not.toHaveBeenCalled();
});

it("edits Wiki directives as source and never automatically loads embedded media", async () => {
  const original =
    ':::wiki rich {"type":"embedBlock","attrs":{"url":"https://www.youtube.com/watch?v=abc123","mode":"embed"}}';
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  expect(fixture.host.querySelector("iframe,img")).toBeNull();
  expect(fixture.host.querySelector("a")?.href).toBe("https://www.youtube.com/watch?v=abc123");
  const { visual, source } = fixture.tabs();
  await act(async () => source.click());
  const textarea = fixture.host.querySelector("textarea");
  if (!textarea) throw new Error("Missing source");
  expect(textarea.value).toBe(original);
  const setSource = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, text);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await setSource(":::wiki rich {");
  expect(onChange).toHaveBeenLastCalledWith(":::wiki rich {");
  await act(async () => visual.click());
  expect(fixture.host.querySelector(".wiki-editor-content")).toBeNull();
  expect(textarea.value).toBe(":::wiki rich {");
  await setSource(`## Changed\n\n${original.replace("abc123", "xyz789")}`);
  await act(async () => visual.click());
  expect(fixture.host.querySelector("h2")?.textContent).toBe("Changed");
  expect(fixture.host.querySelector("a")?.href).toBe("https://www.youtube.com/watch?v=xyz789");
  expect(fixture.host.querySelector("iframe,img")).toBeNull();
});

it("keeps unchanged mixed line endings through textarea insertions and deletions", async () => {
  const original = "\uFEFF---\r\ntags: []\n---\r\nA\nB\r\nC";
  const onChange = vi.fn();
  await act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  await act(async () => fixture.tabs().source.click());
  const area = fixture.host.querySelector("textarea");
  if (!area) throw new Error("Missing source textarea");
  const edit = async (from: number, to: number, insert: string) => {
    await act(async () => {
      area.setRangeText(insert, from, to, "end");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await edit(area.value.length, area.value.length, "!");
  expect(onChange).toHaveBeenLastCalledWith(original + "!");
  const at = area.value.indexOf("B");
  await edit(at, at, "new\n");
  expect(onChange).toHaveBeenLastCalledWith(original.replace("B", "new\nB") + "!");
  await edit(at, at + 4, "");
  expect(onChange).toHaveBeenLastCalledWith(original + "!");
});
