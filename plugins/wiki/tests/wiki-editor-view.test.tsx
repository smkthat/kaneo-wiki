// @vitest-environment jsdom
import type { ButtonProps, SeparatorProps, TextareaProps } from "@kaneo/plugin-sdk/ui";
import type { Editor } from "@tiptap/core";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { mergeDocument, seedDocument } from "../src/server/collaboration/document.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import type { SyncPeer } from "../src/sync.js";
import { WikiEditor } from "../src/web/editor/wiki-editor.js";
import { setCollaboratorNames } from "../src/web/live/extensions.js";
import { decode, encode, LiveSession } from "../src/web/live/session.js";
import { translate } from "./translate.js";

const ui = {
  Label: "label",
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Button: ({ variant: _variant, size: _size, ...props }: ButtonProps) => <button {...props} />,
  Separator: ({ orientation, className }: SeparatorProps) => (
    <span aria-hidden="true" data-orientation={orientation} className={className} />
  ),
  Textarea: ({ className, ...props }: TextareaProps) => (
    <span className={className}>
      <textarea {...props} />
    </span>
  ),
};

let locale: "en-US" | "ru-RU";
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  const rect = new DOMRect(8, 8, 10, 18);
  // JSDOM does not calculate the line geometry Tiptap uses for positioning.
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [rect],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => rect,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ClipboardEvent", Event);
  vi.stubGlobal("scrollBy", vi.fn());
  locale = "en-US";
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui,
    useT: () => translate(locale),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  vi.unstubAllGlobals();
});

function Draft({ original, onChange }: { original: string; onChange: (markdown: string) => void }) {
  const [value, setValue] = useState(original);
  return (
    <WikiEditor
      editable
      value={value}
      onChange={(markdown) => {
        onChange(markdown);
        setValue(markdown);
      }}
    />
  );
}

it.each([
  ["", "***\n\nversion: 1\n\n***\n\nBody"],
  ["\uFEFF", "___\n\nBody"],
  ["\uFEFF---\r\nversion: 2\r\n---\r\n", "---\n\nBody"],
])("reopens the visual edit with its prefix and rule blocks (%j, %j)", async (prefix, body) => {
  const changed = vi.fn();
  const render = (value: string) =>
    act(async () => root.render(<WikiEditor editable value={value} onChange={changed} />));
  await render(prefix + body);
  const surface = () => host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
  await act(async () => root.render(<WikiEditor editable value={value} onChange={onChange} />));
  expect(host.querySelector("textarea")?.value).toBe(value);
  expect(host.querySelector(".wiki-editor-content")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it("filters blocks from the keyboard and converts the current paragraph", async () => {
  await act(async () => root.render(<Draft original="" onChange={vi.fn()} />));
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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

it("expands the same page editor, respects nested Escape and restores navigation on exit", async () => {
  const changed = vi.fn();
  await act(async () =>
    root.render(
      <>
        <nav>Workspace</nav>
        <section className="wiki-main">
          <Draft original="Keep this draft" onChange={changed} />
        </section>
      </>,
    ),
  );
  const page = host.querySelector("section");
  const nav = host.querySelector("nav");
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface || !page || !nav) throw new Error("Missing editor");
  const { editor } = surface;
  const toggle = async (label: string) => {
    const button = page.querySelector<HTMLButtonElement>(`.wiki-editor-toolbar [aria-label="${label}"]`);
    if (!button) throw new Error(`Missing ${label}`);
    await act(async () => button.click());
  };
  await act(async () => {
    editor.commands.insertContentAt(1, "New ");
    editor.commands.setTextSelection({ from: 1, to: 4 });
  });
  const { doc, selection } = editor.state;
  changed.mockClear();
  await toggle("Enter full screen");
  expect(page.hasAttribute("data-fullscreen")).toBe(true);
  expect(nav.inert).toBe(true);
  const escapeKey = () =>
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
  const nested = escapeKey();
  nested.preventDefault();
  await act(async () => {
    page.dispatchEvent(nested);
  });
  expect(page.hasAttribute("data-fullscreen")).toBe(true);
  await act(async () => {
    const editorEscape = escapeKey();
    editorEscape.preventDefault();
    surface.dispatchEvent(editorEscape);
  });
  expect(page.hasAttribute("data-fullscreen")).toBe(false);
  expect(nav.inert).toBe(false);
  await toggle("Enter full screen");
  await toggle("Exit full screen");
  expect(surface.editor).toBe(editor);
  expect(editor.state.doc).toBe(doc);
  expect(editor.state.selection.eq(selection)).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  await toggle("Enter full screen");
  await act(async () => root.render(null));
  expect(nav.inert).toBe(false);
});

it("renders disabled Kaneo checkboxes for readers, including nested items", async () => {
  const value = "- [x] Release\n  - [ ] Проверить сборку\n- [ ] Сообщить команде";
  const changed = vi.fn();
  await act(async () => root.render(<WikiEditor editable={false} value={value} onChange={changed} />));
  const boxes = host.querySelectorAll<HTMLElement>(
    'li[data-type="taskItem"] > .kaneo-task-item-checkbox > [data-slot="checkbox"][role="checkbox"]',
  );
  expect(boxes).toHaveLength(3);
  expect(Array.from(boxes, (box) => box.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
  expect(boxes[1].closest("ul ul")).not.toBeNull();
  expect(boxes[0].getAttribute("aria-label")).toBe("Task item checkbox for Release");
  for (const box of boxes) {
    expect(box.hasAttribute("data-disabled")).toBe(true);
    await act(async () => box.click());
  }
  expect(boxes[0].getAttribute("aria-checked")).toBe("true");
  expect(changed).not.toHaveBeenCalled();
});

it("toggles a Kaneo checkbox and reopens the corresponding Markdown", async () => {
  const changed = vi.fn();
  const original = "- [x] Ready\n- [ ] Notify the team";
  await act(async () => root.render(<Draft original={original} onChange={changed} />));
  const checkbox = () =>
    host.querySelector<HTMLElement>('[role="checkbox"][aria-label="Task item checkbox for Notify the team"]');
  expect(checkbox()).toBeTruthy();
  await act(async () => checkbox()?.click());
  const saved = "- [x] Ready\n- [x] Notify the team";
  expect(changed).toHaveBeenLastCalledWith(saved);
  await act(async () => root.render(<WikiEditor editable={false} value={saved} />));
  expect(checkbox()?.getAttribute("aria-checked")).toBe("true");
});

it("switches the language of node controls without modifying the draft", async () => {
  const original = [
    "- [ ] Pending",
    ':::wiki {"type":"wikiCallout","content":[{"type":"paragraph"}]}',
    ':::wiki {"type":"details","content":[{"type":"detailsSummary","content":[{"type":"text","text":"Summary"}]},{"type":"detailsContent","content":[{"type":"paragraph"}]}]}',
  ].join("\n\n");
  const onChange = vi.fn();
  const render = () => act(async () => root.render(<Draft original={original} onChange={onChange} />));
  await render();
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const { editor } = surface;
  const originalDoc = editor.state.doc;
  const toggle = surface.querySelector<HTMLButtonElement>('[data-type="details"] > button');
  await act(async () => toggle?.click());
  expect(toggle?.parentElement?.classList.contains("is-open")).toBe(true);
  expect(surface.querySelector("aside")?.getAttribute("aria-label")).toBe("Note");
  locale = "ru-RU";
  const t = translate(locale);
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
  expect(host.textContent).toContain(t("editorToolbarShortcut"));
  await act(async () => host.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click());
  expect(host.querySelector("textarea")?.value).toBe(original);
  expect(onChange).not.toHaveBeenCalled();
});

it("uses Russian labels and English aliases for the same slash command", async () => {
  const render = () => act(async () => root.render(<WikiEditor editable value="" />));
  await render();
  locale = "ru-RU";
  const t = translate(locale);
  await render();
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
    expect(choices[0].textContent).toBe(t("editorBlockHeading3"));
  }
  await act(async () => document.querySelector<HTMLButtonElement>(".wiki-block-list button")?.click());
  expect(surface.querySelector("h3")?.textContent).toBe("");
});

async function selectOption(label: string, option: string) {
  const trigger = host.querySelector<HTMLButtonElement>(`button[role="combobox"][aria-label="${label}"]`);
  if (!trigger) throw new Error(`Missing select: ${label}`);
  await act(async () => trigger.click());
  const item = [...document.querySelectorAll<HTMLElement>('.wiki-panel-select-list [role="option"]')].find(
    (item) => item.textContent === option,
  );
  if (!item) throw new Error(`Missing option: ${option}`);
  await act(async () => item.click());
  expect(trigger.textContent).toBe(option);
}

it("localizes counters and formatting choices while keeping their CSS values", async () => {
  locale = "ru-RU";
  const t = translate(locale);
  await act(async () => root.render(<WikiEditor editable value="one two" />));
  expect(host.querySelector(".wiki-statistics")?.textContent).toBe(
    `${t("editorWords_few", { count: 2 })} · ${t("editorCharacters_many", { count: 7 })}`,
  );
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const { editor } = surface;
  await act(async () => {
    editor.view.focus();
    editor.commands.setTextSelection({ from: 1, to: 4 });
  });
  await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${t("editorStyleAndColor")}"]`)?.click());
  await selectOption(t("editorFont"), t("editorSansSerif"));
  await selectOption(t("editorFontSize"), "18px");
  await selectOption(t("editorLineHeight"), "1,5");
  expect(editor.getAttributes("textStyle")).toMatchObject({
    fontFamily: "sans-serif",
    fontSize: "18px",
    lineHeight: "1.5",
  });
  expect(editor.state.selection).toMatchObject({ from: 1, to: 4 });
  await selectOption(t("editorLineHeight"), t("editorSpacing"));
  expect(editor.getAttributes("textStyle").lineHeight).toBeNull();
  expect(host.querySelector(".wiki-close-tools")?.getAttribute("aria-label")).toBe(t("editorCloseTools"));
});

it("changes the code language and resets to plain text without modifying the code", async () => {
  await act(async () => root.render(<WikiEditor editable value={"```js\nhello\n```"} />));
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  await selectOption("Code language", "python");
  expect(surface.editor.getAttributes("codeBlock").language).toBe("python");
  await selectOption("Code language", "Plain text");
  expect(surface.editor.getAttributes("codeBlock").language).toBeNull();
  expect(surface.querySelector("code")?.textContent).toBe("hello");
});

it("dismisses a formatting list with Escape before closing the tools", async () => {
  await act(async () => root.render(<WikiEditor editable value="one two" />));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Style and color"]')?.click());
  const trigger = host.querySelector<HTMLButtonElement>('button[role="combobox"][aria-label="Font"]');
  if (!trigger) throw new Error("Missing font filter");
  const key = (element: Element, key: string) => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  };
  await act(async () => {
    trigger.focus();
    key(trigger, "ArrowDown");
  });
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const choice = document.querySelector('.wiki-panel-select-list [role="option"]');
  if (!choice) throw new Error("Missing font choices");
  await act(async () => key(choice, "Escape"));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(trigger.isConnected).toBe(true);
  await act(async () => key(trigger, "Escape"));
  expect(trigger.isConnected).toBe(false);
});

it.each(["en-US", "ru-RU"] as const)(
  "replaces matches with the latest replacement field value in %s",
  async (language) => {
    locale = language;
    const t = translate(language);
    await act(async () => root.render(<Draft original="one plus one" onChange={vi.fn()} />));
    const click = async (label: string) =>
      act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)?.click());
    const fill = async (label: string, value: string) => {
      const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      if (!input) throw new Error(`Missing ${label}`);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const replaceAll = () =>
      act(async () =>
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent === t("editorReplaceAll"))
          ?.click(),
      );
    await click(t("editorFindAndReplace"));
    await fill(t("editorFindText"), "one");
    await fill(t("editorReplacement"), "two");
    await replaceAll();
    expect(host.querySelector(".wiki-editor-content")?.textContent).toBe("two plus two");
    await click(t("editorCloseTools"));
    await click(t("editorFindAndReplace"));
    await fill(t("editorFindText"), "plus ");
    await replaceAll();
    expect(host.querySelector(".wiki-editor-content")?.textContent).toBe("two two");
  },
);

it("preserves formatting when opening the editor and undoing an edit", async () => {
  const original = "Résumé\n=========\n\nBody text\n";
  const onChange = vi.fn<(markdown: string) => void>();

  await act(async () => root.render(<Draft original={original} onChange={onChange} />));
  expect(host.querySelector("h1")?.textContent).toBe("Résumé");
  expect(onChange).not.toHaveBeenCalled();
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
  await act(async () => root.render(<WikiEditor editable value={original} onChange={onChange} />));
  expect(host.querySelector("textarea")?.value).toBe(original);
  expect(host.querySelector("iframe, img, [contenteditable=true]")).toBeNull();
  await act(async () => root.render(<WikiEditor editable={false} value={original} />));
  expect(host.querySelector("pre")?.textContent).toBe(original);
  expect(host.querySelector("iframe, img, textarea")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it("opens a private attachment in one action in read mode", async () => {
  const path = "/api/plugins/wiki/projects/project-1/pages/page-1/assets/asset-1/download";
  const onAssetClick = vi.fn<(path: string) => void>();
  await act(async () =>
    root.render(<WikiEditor editable={false} value={`[File](${path})`} onAssetClick={onAssetClick} />),
  );
  const link = host.querySelector("a");
  expect(host.querySelector("[contenteditable=false]")).not.toBeNull();
  expect(link?.getAttribute("href")).toBe(path);
  expect(onAssetClick).not.toHaveBeenCalled();
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  link?.dispatchEvent(click);
  expect(onAssetClick).toHaveBeenCalledExactlyOnceWith(path);
  expect(click.defaultPrevented).toBe(true);
});

it("pastes clipboard text without embedding external HTML", async () => {
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original="Opening text" onChange={onChange} />));
  const surface = host.querySelector(".wiki-editor-content");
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
  expect(host.querySelector("iframe, img, kaneo-embed")).toBeNull();
  expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("Text from the clipboard"));
});

it("switches modes by keyboard and shows the selection’s formatting", async () => {
  const original = "## Heading\n\nSome **bold** text";
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original={original} onChange={onChange} />));
  const heading = host.querySelector<HTMLButtonElement>('button[aria-label="Heading level two"]');
  const bold = host.querySelector<HTMLButtonElement>('button[aria-label="Bold"]');
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  expect(heading?.getAttribute("aria-pressed")).toBe("true");
  if (!surface || !bold) throw new Error("Toolbar or editor was not found");
  await act(async () => {
    surface.editor.commands.setTextSelection({ from: 15, to: 19 });
  });
  expect(bold.getAttribute("aria-pressed")).toBe("true");
  expect(heading?.getAttribute("aria-pressed")).toBe("false");
  await act(async () => {
    bold.click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  expect(surface.querySelector("strong")).toBeNull();
  const [visual, source] = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  await act(async () => {
    visual.focus();
    visual.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(document.activeElement).toBe(source);
  await act(async () => {
    source.click();
  });
  expect(host.querySelector("textarea")?.value).toContain("Some bold text");
  expect(host.querySelector(".wiki-editor-toolbar")).toBeNull();
  await act(async () => {
    visual.click();
  });
  expect(host.querySelector(".wiki-editor-content")?.textContent).toContain("Some bold text");
  expect(host.querySelector("textarea")).toBeNull();
});

it("opens the current table toolbar with the keyboard and inserts a column", async () => {
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original={"| A | B |\n| --- | --- |\n| a | b |"} onChange={onChange} />));
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  await act(async () => {
    surface.editor.commands.setTextSelection(4);
    surface.editor.view.focus();
  });
  await act(async () => {
    surface.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F10",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  const table = host.querySelector('[role="toolbar"][aria-label="Table actions"]');
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  expect(table?.contains(document.activeElement)).toBe(true);
  const after = table?.querySelector<HTMLButtonElement>('button[aria-label="Insert column right"]');
  await vi.waitFor(() => expect(after?.tabIndex).toBe(-1));
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await vi.waitFor(() => expect(document.activeElement).toBe(after));
  expect(document.querySelector(".wiki-editor-tooltip")?.textContent).toBe("Insert column right");
  const selection = surface.editor.state.selection.toJSON();
  await act(async () => {
    after?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(document.activeElement).toBe(surface);
  expect(surface.editor.state.selection.toJSON()).toEqual(selection);

  await act(async () => {
    after?.click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  expect(surface.querySelectorAll("tr:first-child th")).toHaveLength(3);
  expect(onChange).toHaveBeenCalled();
});

it("offers H2 through H6 in the toolbar and omits H1", async () => {
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original="Heading text" onChange={onChange} />));
  expect(host.querySelector('button[aria-label="Heading level one"]')).toBeNull();
  const surface = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const names = ["two", "three", "four", "five", "six"];
  for (const [index, name] of names.entries()) {
    const button = host.querySelector<HTMLButtonElement>(`button[aria-label="Heading level ${name}"]`);
    expect(button).not.toBeNull();
    await act(async () => {
      surface.editor.commands.setTextSelection(1);
      button?.click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(surface.querySelector(`h${index + 2}`)?.textContent).toBe("Heading text");
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining(`${"#".repeat(index + 2)} Heading text`));
  }
});

it("keeps a block without an ID byte-identical across visual and source tabs", async () => {
  const original = ':::wiki {"type":"wikiCallout","content":[{"type":"paragraph"}]}';
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original={original} onChange={onChange} />));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
  const [visual, source] = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  await act(async () => source.click());
  expect(host.querySelector("textarea")?.value).toBe(original);
  await act(async () => visual.click());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
  expect(onChange).not.toHaveBeenCalled();
});

it("edits Wiki directives as source and never automatically loads embedded media", async () => {
  const original =
    ':::wiki {"type":"embedBlock","attrs":{"url":"https://www.youtube.com/watch?v=abc123","mode":"embed"}}';
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => root.render(<Draft original={original} onChange={onChange} />));
  expect(host.querySelector("iframe,img")).toBeNull();
  expect(host.querySelector("a")?.href).toBe("https://www.youtube.com/watch?v=abc123");
  const [visual, source] = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  await act(async () => source.click());
  const textarea = host.querySelector("textarea");
  if (!textarea) throw new Error("Missing source");
  expect(textarea.value).toBe(original);
  const setSource = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea, text);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await setSource(":::wiki {");
  expect(onChange).toHaveBeenLastCalledWith(":::wiki {");
  await act(async () => visual.click());
  expect(host.querySelector(".wiki-editor-content")).toBeNull();
  expect(textarea.value).toBe(":::wiki {");
  await setSource(`## Changed\n\n${original.replace("abc123", "xyz789")}`);
  await act(async () => visual.click());
  expect(host.querySelector("h2")?.textContent).toBe("Changed");
  expect(host.querySelector("a")?.href).toBe("https://www.youtube.com/watch?v=xyz789");
  expect(host.querySelector("iframe,img")).toBeNull();
});

it("binds two visual editors to the HTTP projection and isolates their undo histories", async () => {
  const initial = "## Shared\r\n\r\n🧭 Start";
  let page = {
    id: "p",
    revision: 1,
    content: initial,
    title: "Page",
    parentId: null,
    authorId: null,
    position: 0,
    deletedAt: null,
    updatedAt: "",
  };
  let stored = seedDocument(initial);
  const peers: SyncPeer[] = [];
  function connect() {
    const open = {
      generation: "room",
      page,
      update: encode(stored.state),
      vector: encode(stored.vector),
    };
    return new LiveSession(
      open,
      async (input) => {
        if (input.update) {
          const merged = mergeDocument(page.content, stored.state, input.update);
          stored = merged;
          page = {
            ...page,
            revision: page.revision + 1,
            content: merged.content,
          };
        }
        return {
          generation: "room",
          page,
          peers: [...peers],
          vector: encode(stored.vector),
          update: encode(Y.diffUpdate(stored.state, decode(input.vector))),
        };
      },
      () => {},
    );
  }
  const a = connect(),
    b = connect();
  try {
    await act(async () =>
      root.render(
        <>
          <WikiEditor editable value={initial} session={a} />
          <WikiEditor editable value={initial} session={b} />
        </>,
      ),
    );
    const [one, two] = Array.from(host.querySelectorAll<HTMLElement & { editor: Editor }>(".wiki-editor-content"));
    expect(one.textContent).toBe("Shared🧭 Start");
    await act(async () => {
      await a.sync();
      await b.sync();
    });
    expect(page).toMatchObject({ revision: 1, content: initial });
    expect(a.getSnapshot().dirty).toBe(false);
    await act(async () => {
      one.editor.commands.insertContentAt(1, "Left ");
      two.editor.commands.insertContentAt(two.editor.state.doc.content.size - 1, " Right");
      await a.sync();
      await b.sync();
      await a.sync();
    });
    expect(page.content).toContain("## Left Shared");
    expect(one.textContent).toBe("Left Shared🧭 Start Right");
    expect(two.textContent).toBe(one.textContent);
    await act(async () => {
      one.editor.commands.undo();
      await a.sync();
      await b.sync();
    });
    expect(two.textContent).toBe("Shared🧭 Start Right");
    expect(page.content).toContain("Start Right");

    const anchor = Y.createRelativePositionFromTypeIndex(b.doc.getXmlFragment("default"), 0);
    peers.push({
      clientId: b.doc.clientID,
      userId: "b",
      color: "#2563eb",
      cursor: { anchor, head: anchor },
    });
    const names = new Map<string, string>();
    await act(async () => {
      setCollaboratorNames(one.editor, a, names, "Member");
      await a.sync();
    });
    await vi.waitFor(() => {
      expect(one.querySelector(".collaboration-carets__label")?.textContent).toBe("Member");
    });
    const label = one.querySelector(".collaboration-carets__label");
    const fallback = translate("ru-RU")("liveMember");
    await act(async () => setCollaboratorNames(one.editor, a, names, fallback));
    expect(label?.textContent).toBe(fallback);
    await act(async () => setCollaboratorNames(one.editor, a, new Map([["b", "Taylor"]]), fallback));
    expect(label?.textContent).toBe("Taylor");
    expect(a.getSnapshot().dirty).toBe(false);
    const remote = new Y.Doc();
    try {
      Y.applyUpdate(remote, stored.state);
      const heading = remote.getXmlFragment("default").get(0) as Y.XmlElement;
      (heading.get(0) as Y.XmlText).insert(0, "🧭");
      const change = encode(Y.encodeStateAsUpdate(remote, stored.vector));
      const merged = mergeDocument(page.content, stored.state, change);
      stored = merged;
      page = { ...page, revision: page.revision + 1, content: merged.content };
      const revision = page.revision;
      await act(async () => {
        await a.sync();
        await b.sync();
        await a.sync();
      });
      expect(page.revision).toBe(revision);
      expect(one.editor.state.doc.firstChild?.textContent).toBe("🧭Shared");
      await act(async () => {
        one.editor.view.dispatch(one.editor.state.tr.insertText("😀", 1));
        one.editor.commands.setEmoji("smile");
        await a.sync();
        await b.sync();
      });
      const headingContent = two.editor.state.doc.firstChild?.content.content ?? [];
      expect(headingContent.filter((node) => node.type.name === "emoji").map((node) => node.attrs?.name)).toEqual(
        expect.arrayContaining(["grinning", "smile"]),
      );
    } finally {
      remote.destroy();
    }
  } finally {
    await act(async () => root.render(null));
    a.destroy();
    b.destroy();
  }
});

it("updates the finder while typing without scrolling back to the match", async () => {
  const { TaskFinder } = await import("../src/web/task-finder.js");
  const card = {
    type: "wikiEntityCard",
    attrs: { kind: "task", id: "a" },
  };
  const draft = <Draft original={`:::wiki ${JSON.stringify(card)}\n\nEnd`} onChange={vi.fn()} />;
  await act(async () => root.render(draft));
  const editor = host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content")?.editor;
  if (!editor) throw new Error("Missing editor");
  const close = vi.fn();
  const finder = <TaskFinder editor={editor} taskId="a" check={async () => true} onClose={close} />;
  const openFinder = () =>
    act(async () =>
      root.render(
        <>
          {draft}
          {finder}
        </>,
      ),
    );
  await openFinder();
  const match = host.querySelector<HTMLElement>(".wiki-task-match");
  if (!match) throw new Error("Missing match");
  const scroll = vi.fn();
  match.scrollIntoView = scroll;
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
  });
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size, card);
  });
  expect(host.querySelector(".wiki-task-match")).toBe(match);
  expect(host.querySelector(".wiki-task-finder [role=status]")?.textContent).toBe("1 of 2");
  expect(scroll).not.toHaveBeenCalled();
  await act(async () => root.render(draft));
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
    locale = lang;
    const { TaskFinder } = await import("../src/web/task-finder.js");
    const attrs = { kind: "task", id: "a" };
    const source =
      "---\ntags: [QA]\n---\n" +
      ["wikiEntityCard", "wikiEntityCard"].map((type) => ":::wiki " + JSON.stringify({ type, attrs })).join("\n\n");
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
      await act(async () => root.render(view()));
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
      await act(async () => root.render(view(surface)));
      const controls = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".wiki-task-finder button"));
      const position = () => host.querySelector(".wiki-task-finder [role=status]")?.textContent;
      const first = translate(lang)("taskMatchPosition", {
        current: 1,
        total: 2,
      });
      const second = translate(lang)("taskMatchPosition", {
        current: 2,
        total: 2,
      });
      expect(position()).toBe(first);
      expect(document.activeElement).toBe(controls().at(-1));
      expect(host.querySelectorAll(".wiki-task-match")).toHaveLength(1);
      await act(async () => controls()[0].click());
      expect(position()).toBe(second);
      await act(async () => controls()[1].click());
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
      await act(async () => root.render(null));
    }
  },
);

it("keeps unchanged mixed line endings through textarea insertions and deletions", async () => {
  const original = "\uFEFF---\r\ntags: []\n---\r\nA\nB\r\nC";
  const onChange = vi.fn();
  await act(async () => root.render(<Draft original={original} onChange={onChange} />));
  await act(async () => host.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click());
  const area = host.querySelector("textarea");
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
