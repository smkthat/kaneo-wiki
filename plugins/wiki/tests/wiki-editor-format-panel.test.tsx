// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { inspectWikiSource } from "../src/shared/document/markdown-codec.js";
import { Draft, setupEditorView } from "./wiki-editor-fixture.js";

const fixture = setupEditorView();

type EditorSurface = HTMLElement & { editor: Editor };

/** Require a visible editor control before interacting with it. */
function control<T extends HTMLElement>(selector: string, parent: ParentNode = fixture.host) {
  const match = parent.querySelector<T>(selector);
  if (!match) throw new Error(`Missing editor control: ${selector}`);
  return match;
}

/** Find a text-labeled button in its toolbar, panel or menu. */
function choice(parent: ParentNode, selector: string, label: string) {
  const button = [...parent.querySelectorAll<HTMLButtonElement>(selector)].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Missing editor action: ${label}`);
  return button;
}

/** Render a controlled Wiki draft and capture the Markdown emitted by edits. */
async function openDraft(original: string) {
  const changed = vi.fn<(markdown: string) => void>();
  await act(async () => fixture.root.render(<Draft original={original} onChange={changed} />));
  const surface = control<EditorSurface>('[role="textbox"][aria-label="Page content"]');
  return { surface, editor: surface.editor, changed };
}

/** Wait for Tiptap's scheduled focus after applying or dismissing the field. */
async function afterFocus(action: () => void) {
  await act(async () => {
    action();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

/** Open the real formatting panel using its toolbar or block-menu entry point. */
async function openField(label: "Link" | "Ruby text" | "Inline math" | "Math block") {
  if (label === "Link") {
    await act(async () => control<HTMLButtonElement>('[role="toolbar"] button[aria-label="Link"]').click());
  } else if (label === "Ruby text") {
    await act(async () => control<HTMLButtonElement>('button[aria-label="Style and color"]').click());
    const style = control('fieldset[aria-label="Style"]');
    await act(async () => choice(style, "button", label).click());
  } else {
    await act(async () => control<HTMLButtonElement>('button[aria-label="Insert block"]').click());
    const menu = control('[role="listbox"][aria-label="Insert block"]', document);
    await act(async () => choice(menu, '[role="option"]', label).click());
  }
  return field(label);
}

/** Return the named field and verify that it received focus on opening. */
function field(label: string) {
  const panel = control<HTMLFieldSetElement>(`fieldset[aria-label="${label}"]`);
  const input = control<HTMLInputElement>(`input[aria-label="${label}"]`, panel);
  expect(document.activeElement).toBe(input);
  return { panel, input, apply: choice(panel, "button", "Apply") };
}

/** Enter text through React's input handler. */
async function fill(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) throw new Error("Missing native input setter");
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Dispatch a native key event so React receives the IME composition state. */
function press(input: HTMLInputElement, key: string, isComposing = false) {
  const event = new KeyboardEvent("keydown", { key, isComposing, bubbles: true, cancelable: true });
  input.dispatchEvent(event);
  return event;
}

/** Verify that the draft's persisted Markdown decodes to the current editor document. */
function expectRoundTrip({ editor, changed }: Awaited<ReturnType<typeof openDraft>>) {
  const markdown = changed.mock.lastCall?.[0];
  if (markdown === undefined) throw new Error("The editor did not emit Markdown");
  expect(inspectWikiSource(editor, markdown).toJSON()).toEqual(editor.getJSON());
  return markdown;
}

it.each([
  { mode: "a selected range", end: 9, linkText: "Read", rest: " it." },
  { mode: "a caret", end: 5, linkText: "https://docs.example/old", rest: "Read it." },
])("inserts, edits and removes a link with $mode", async ({ mode, end, linkText, rest }) => {
  const draft = await openDraft("See Read it.");
  const { editor, surface } = draft;
  const before = "See ";
  const oldUrl = "https://docs.example/old";
  const newUrl = "https://docs.example/new";
  const from = before.length + 1;
  await act(async () => editor.commands.setTextSelection({ from, to: end }));
  const insert = await openField("Link");
  expect(insert.input.value).toBe("");
  expect(insert.apply.disabled).toBe(true);
  await fill(insert.input, `  ${oldUrl}  `);
  await afterFocus(() => insert.apply.click());
  expect(insert.panel.isConnected).toBe(false);
  expect(document.activeElement).toBe(surface);
  const added = control<HTMLAnchorElement>("a[href]", surface);
  expect(added.textContent).toBe(linkText);
  expect(added.getAttribute("href")).toBe(oldUrl);
  expect(expectRoundTrip(draft)).toBe(`${before}[${linkText}](${oldUrl})${rest}`);

  const selection = mode === "a caret" ? from + 1 : { from, to: end };
  await act(async () => editor.commands.setTextSelection(selection));
  const edit = await openField("Link");
  expect(edit.input.value).toBe(oldUrl);
  await fill(edit.input, newUrl);
  await afterFocus(() => edit.apply.click());
  expect(control<HTMLAnchorElement>("a[href]", surface).getAttribute("href")).toBe(newUrl);
  expect(expectRoundTrip(draft)).toBe(`${before}[${linkText}](${newUrl})${rest}`);

  await act(async () => editor.commands.setTextSelection(selection));
  const remove = await openField("Link");
  await afterFocus(() => choice(remove.panel, "button", "Remove").click());
  expect(surface.querySelector("a[href]")).toBeNull();
  expect(surface.textContent).toBe(before + linkText + rest);
  expect(document.activeElement).toBe(surface);
  expectRoundTrip(draft);
});

it.each(["javascript:alert(1)", "https://user:password@docs.example/"])(
  "leaves the document and selection intact for an invalid link (%s)",
  async (value) => {
    const { editor, changed } = await openDraft("Read this.");
    await act(async () => editor.commands.setTextSelection({ from: 6, to: 10 }));
    const { doc, selection } = editor.state;
    const { panel, input, apply } = await openField("Link");
    await fill(input, value);
    expect(apply.disabled).toBe(true);
    expect(panel.querySelector('[role="alert"]')?.textContent).toBe("Use a web, email or relative URL.");
    await act(async () => {
      apply.click();
      press(input, "Enter");
    });
    expect(panel.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(editor.state.doc.eq(doc)).toBe(true);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(changed).not.toHaveBeenCalled();
  },
);

it("ignores composing Enter and applies the link on ordinary Enter", async () => {
  const draft = await openDraft("Guide");
  const { editor, surface, changed } = draft;
  await act(async () => editor.commands.setTextSelection({ from: 1, to: 6 }));
  const { input, panel } = await openField("Link");
  await fill(input, "/docs/guide");
  await act(async () => press(input, "Enter", true));
  expect(panel.isConnected).toBe(true);
  expect(document.activeElement).toBe(input);
  expect(surface.querySelector("a")).toBeNull();
  expect(changed).not.toHaveBeenCalled();

  await afterFocus(() => expect(press(input, "Enter").defaultPrevented).toBe(true));
  expect(panel.isConnected).toBe(false);
  expect(document.activeElement).toBe(surface);
  expect(expectRoundTrip(draft)).toBe("[Guide](/docs/guide)");
});

it.each(["Escape", "Close tools"])("cancels a pending link edit with %s and restores focus", async (action) => {
  const { editor, surface, changed } = await openDraft("[Guide](/docs/guide) and notes");
  await act(async () => editor.commands.setTextSelection({ from: 1, to: 6 }));
  const { doc, selection } = editor.state;
  const { panel, input } = await openField("Link");
  await fill(input, "/docs/replacement");
  await afterFocus(() => {
    if (action === "Escape") press(input, "Escape");
    else control<HTMLButtonElement>('button[aria-label="Close tools"]', panel).click();
  });
  expect(panel.isConnected).toBe(false);
  expect(document.activeElement).toBe(surface);
  expect(editor.state.doc.eq(doc)).toBe(true);
  expect(editor.state.selection.eq(selection)).toBe(true);
  expect(changed).not.toHaveBeenCalled();
});

it("requires selected text to insert ruby and edits and removes the mark at a caret", async () => {
  const original = "漢字を読む";
  const draft = await openDraft(original);
  const { editor, surface, changed } = draft;
  const empty = await openField("Ruby text");
  await fill(empty.input, "かんじ");
  expect(empty.panel.textContent).toContain("Select text to annotate.");
  expect(empty.apply.disabled).toBe(true);
  await act(async () => press(empty.input, "Enter"));
  expect(surface.querySelector("ruby")).toBeNull();
  expect(changed).not.toHaveBeenCalled();
  await afterFocus(() => press(empty.input, "Escape"));

  await act(async () => editor.commands.setTextSelection({ from: 1, to: 3 }));
  const insert = await openField("Ruby text");
  await fill(insert.input, "かんじ");
  await afterFocus(() => insert.apply.click());
  expect(editor.state.doc.firstChild?.firstChild?.textContent).toBe("漢字");
  expect(surface.querySelector("ruby rt")?.textContent).toBe("かんじ");
  expectRoundTrip(draft);

  await act(async () => editor.commands.setTextSelection(2));
  const edit = await openField("Ruby text");
  expect(edit.input.value).toBe("かんじ");
  await fill(edit.input, "カンジ");
  await afterFocus(() => edit.apply.click());
  expect(editor.state.doc.firstChild?.firstChild?.textContent).toBe("漢字");
  expect(surface.querySelector("ruby rt")?.textContent).toBe("カンジ");
  expectRoundTrip(draft);

  const remove = await openField("Ruby text");
  await afterFocus(() => choice(remove.panel, "button", "Remove").click());
  expect(surface.querySelector("ruby")).toBeNull();
  expect(surface.textContent).toBe(original);
  expect(expectRoundTrip(draft)).toBe(original);
});

it.each([
  { label: "Inline math", nodeType: "inlineMath", dataType: "inline-math", inline: true },
  { label: "Math block", nodeType: "blockMath", dataType: "block-math", inline: false },
] as const)("inserts and edits $label in place", async ({ label, nodeType, dataType, inline }) => {
  const original = "Area";
  const draft = await openDraft(original);
  const { editor, surface } = draft;
  const end = original.length + 1;
  await act(async () => editor.commands.setTextSelection(end));
  const insert = await openField(label);
  expect(insert.input.value).toBe("");
  await fill(insert.input, "  x^2  ");
  await afterFocus(() => insert.apply.click());
  const mathSelector = `[data-type="${dataType}"]`;
  const math = control<HTMLElement>(mathSelector, surface);
  expect(math.getAttribute("data-latex")).toBe("x^2");
  const pos = inline ? end : end + 1;
  expect(editor.state.doc.nodeAt(pos)?.toJSON()).toEqual({ type: nodeType, attrs: { latex: "x^2" } });
  expectRoundTrip(draft);

  // JSDOM cannot map mouse coordinates to a rendered equation.
  const geometry = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos, inside: pos, affinity: 0 });
  try {
    await act(async () => {
      math.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      math.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    });
  } finally {
    geometry.mockRestore();
  }
  const edit = field(label);
  expect(edit.input.value).toBe("x^2");
  await fill(edit.input, "x^3");
  await afterFocus(() => edit.apply.click());
  expect(edit.panel.isConnected).toBe(false);
  expect(document.activeElement).toBe(surface);
  expect(surface.querySelectorAll(mathSelector)).toHaveLength(1);
  expect(editor.state.doc.nodeAt(pos)?.toJSON()).toEqual({ type: nodeType, attrs: { latex: "x^3" } });
  expect(editor.state.doc.textContent).toBe(original);
  expectRoundTrip(draft);
});
