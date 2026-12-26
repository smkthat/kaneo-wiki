// @vitest-environment jsdom
/** Exercise editing, keyboard navigation and selection state through the toolbar. */
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { translate } from "./translate.js";
import { setupEditorView, Draft } from "./wiki-editor-fixture.js";

const fixture = setupEditorView();

it("expands the same page editor, respects nested Escape and restores navigation on exit", async () => {
  const changed = vi.fn();
  await act(async () =>
    fixture.root.render(
      <>
        <nav>Workspace</nav>
        <section className="wiki-main">
          <Draft original="Keep this draft" onChange={changed} />
        </section>
      </>,
    ),
  );
  const page = fixture.host.querySelector("section");
  const nav = fixture.host.querySelector("nav");
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
  await act(async () => fixture.root.render(null));
  expect(nav.inert).toBe(false);
});

async function selectOption(label: string, option: string) {
  const trigger = fixture.host.querySelector<HTMLButtonElement>(`button[role="combobox"][aria-label="${label}"]`);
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
  fixture.locale = "ru-RU";
  const t = translate(fixture.locale);
  await act(async () => fixture.root.render(<WikiEditor editable value="one two" />));
  expect(fixture.host.querySelector(".wiki-statistics")?.textContent).toBe(
    `${t("editorWords_few", { count: 2 })} · ${t("editorCharacters_many", { count: 7 })}`,
  );
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const { editor } = surface;
  await act(async () => {
    editor.view.focus();
    editor.commands.setTextSelection({ from: 1, to: 4 });
  });
  await act(async () =>
    fixture.host.querySelector<HTMLButtonElement>(`[aria-label="${t("editorStyleAndColor")}"]`)?.click(),
  );
  await selectOption(t("editorFont"), t("editorSansSerif"));
  await selectOption(t("editorFontSize"), "18px");
  await selectOption(t("editorLineHeight"), "1,5");
  expect(editor.getAttributes("textStyle")).toMatchObject({
    fontFamily: "sans-serif",
    fontSize: "18px",
    lineHeight: "1.5",
  });
  expect(editor.state.selection).toMatchObject({ from: 1, to: 4 });
  const pickColor = async (kind: string, color: string) => {
    const label = t("editorColor", { kind, color });
    const button = fixture.host.querySelector<HTMLButtonElement>(`.wiki-colors button[aria-label="${label}"]`);
    if (!button) throw new Error(`Missing color: ${label}`);
    await act(async () => button.click());
    expect(editor.state.selection).toMatchObject({ from: 1, to: 4 });
  };
  for (const [kind, mark, attribute, color] of [
    ["editorText", "textStyle", "color", "#dc2626"],
    ["editorHighlight", "highlight", "color", "#dc262640"],
    ["editorBackground", "textStyle", "backgroundColor", "#dc262640"],
  ] as const) {
    await pickColor(t(kind), color);
    expect(editor.getAttributes(mark)[attribute]).toBe(color);
    await pickColor(t(kind), t("editorDefaultColor"));
    expect(editor.getAttributes(mark)[attribute] ?? null).toBeNull();
  }
  await selectOption(t("editorLineHeight"), t("editorSpacing"));
  expect(editor.getAttributes("textStyle").lineHeight).toBeNull();
  expect(fixture.host.querySelector(".wiki-close-tools")?.getAttribute("aria-label")).toBe(t("editorCloseTools"));
});

it("changes the code language and resets to plain text without modifying the code", async () => {
  await act(async () => fixture.root.render(<WikiEditor editable value={"```js\nhello\n```"} />));
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  await selectOption("Code language", "python");
  expect(surface.editor.getAttributes("codeBlock").language).toBe("python");
  await selectOption("Code language", "Plain text");
  expect(surface.editor.getAttributes("codeBlock").language).toBeNull();
  expect(surface.querySelector("code")?.textContent).toBe("hello");
});

it("dismisses a formatting list with Escape before closing the tools", async () => {
  await act(async () => fixture.root.render(<WikiEditor editable value="one two" />));
  await act(async () => fixture.host.querySelector<HTMLButtonElement>('[aria-label="Style and color"]')?.click());
  const trigger = fixture.host.querySelector<HTMLButtonElement>('button[role="combobox"][aria-label="Font"]');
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
    fixture.locale = language;
    const t = translate(language);
    await act(async () => fixture.root.render(<Draft original="one plus one" onChange={vi.fn()} />));
    const click = async (label: string) =>
      act(async () => fixture.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)?.click());
    const fill = async (label: string, value: string) => {
      const input = fixture.host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      if (!input) throw new Error(`Missing ${label}`);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const replaceAll = () =>
      act(async () =>
        Array.from(fixture.host.querySelectorAll("button"))
          .find((b) => b.textContent === t("editorReplaceAll"))
          ?.click(),
      );
    await click(t("editorFindAndReplace"));
    await fill(t("editorFindText"), "one");
    await fill(t("editorReplacement"), "two");
    await replaceAll();
    expect(fixture.host.querySelector(".wiki-editor-content")?.textContent).toBe("two plus two");
    await click(t("editorCloseTools"));
    await click(t("editorFindAndReplace"));
    await fill(t("editorFindText"), "plus ");
    await replaceAll();
    expect(fixture.host.querySelector(".wiki-editor-content")?.textContent).toBe("two two");
  },
);

it("switches modes by keyboard and shows the selection’s formatting", async () => {
  const original = "## Heading\n\nSome **bold** text";
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<Draft original={original} onChange={onChange} />));
  const heading = fixture.host.querySelector<HTMLButtonElement>('button[aria-label="Heading level two"]');
  const bold = fixture.host.querySelector<HTMLButtonElement>('button[aria-label="Bold"]');
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
  const { visual, source } = fixture.tabs();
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
  expect(fixture.host.querySelector("textarea")?.value).toContain("Some bold text");
  expect(fixture.host.querySelector(".wiki-editor-toolbar")).toBeNull();
  await act(async () => {
    visual.click();
  });
  expect(fixture.host.querySelector(".wiki-editor-content")?.textContent).toContain("Some bold text");
  expect(fixture.host.querySelector("textarea")).toBeNull();
});

it("opens the current table toolbar with the keyboard and inserts a column", async () => {
  const onChange = vi.fn<(markdown: string) => void>();
  await act(async () =>
    fixture.root.render(<Draft original={"| A | B |\n| --- | --- |\n| a | b |"} onChange={onChange} />),
  );
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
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
  const table = fixture.host.querySelector('[role="toolbar"][aria-label="Table actions"]');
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
  await act(async () => fixture.root.render(<Draft original="Heading text" onChange={onChange} />));
  expect(fixture.host.querySelector('button[aria-label="Heading level one"]')).toBeNull();
  const surface = fixture.host.querySelector<HTMLElement & { editor: Editor }>(".wiki-editor-content");
  if (!surface) throw new Error("Editor is not open");
  const names = ["two", "three", "four", "five", "six"];
  for (const [index, name] of names.entries()) {
    const button = fixture.host.querySelector<HTMLButtonElement>(`button[aria-label="Heading level ${name}"]`);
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
