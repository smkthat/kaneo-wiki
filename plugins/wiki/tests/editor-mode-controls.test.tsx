// @vitest-environment jsdom
/** Protect header mode placement, source restrictions and pending-save boundaries. */
import { act } from "react";
import { expect, it } from "vitest";
import { setupWikiNavigation, t, typeInto } from "./wiki-navigation-fixture.js";

/** Require a named mode button in the page action row. */
function mode(wiki: ReturnType<typeof setupWikiNavigation>, key: "editorVisual" | "editorSource") {
  const header = wiki.host.querySelector(".wiki-panel-form > .wiki-document-toolbar");
  const control = header?.querySelector<HTMLButtonElement>(`button[aria-label="${t(key)}"]`);
  expect(control).toBeDefined();
  if (!control) throw new Error("Missing header editor mode");
  return control;
}

it("keeps icon modes before Cancel/Save and preserves source when changing views", async () => {
  const wiki = setupWikiNavigation("p", "a");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  await wiki.until(() => expect(wiki.host.querySelector('[role="tab"]')).not.toBeNull());
  const visual = mode(wiki, "editorVisual"),
    source = mode(wiki, "editorSource");
  expect(visual.textContent).toBe("");
  expect(source.textContent).toBe("");
  const cancel = wiki.button(t("cancel"));
  if (!cancel) throw new Error("Missing cancel action");
  expect(source.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await wiki.click(visual);
  await wiki.click(source);
  await act(async () => {
    source.focus();
    source.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(visual.getAttribute("aria-selected")).toBe("true");
  for (const [key, selected] of [
    ["ArrowRight", source],
    ["Home", visual],
    ["End", source],
  ] as const) {
    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    expect(selected.getAttribute("aria-selected")).toBe("true");
  }
  await wiki.click(source);
  expect(wiki.host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t("editorSource")}"]`)?.value).toBe(
    "Notes for Overview",
  );
  expect(wiki.patch).not.toHaveBeenCalled();
});

it("keeps the visual header mode disabled for unsupported source", async () => {
  const wiki = setupWikiNavigation("p", "a");
  const page = wiki.pages.get("p")?.[0];
  if (!page) throw new Error("Missing page fixture");
  page.content = "<div>Keep this source</div>";
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  await wiki.until(() => expect(wiki.host.querySelector('[role="tab"]')).not.toBeNull());
  expect(mode(wiki, "editorVisual").getAttribute("aria-disabled")).toBe("true");
  await wiki.click(mode(wiki, "editorVisual"));
  expect(mode(wiki, "editorSource").getAttribute("aria-selected")).toBe("true");
  await act(async () => {
    const source = mode(wiki, "editorSource");
    source.focus();
    source.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  });
  expect(mode(wiki, "editorSource").getAttribute("aria-selected")).toBe("true");
  expect(wiki.host.textContent).toContain(t("editorSourceOnly"));
});

it("disables the header modes during a pending save outside the editor fieldset", async () => {
  const wiki = setupWikiNavigation("p", "a");
  const save = wiki.patch.getMockImplementation();
  if (!save) throw new Error("Missing save fixture");
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  wiki.patch.mockImplementation(async (...args) => {
    await held;
    return save(...args);
  });
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  await wiki.until(() => expect(wiki.host.querySelector('[role="tab"]')).not.toBeNull());
  const input = wiki.host.querySelector<HTMLInputElement>(".wiki-panel-field input");
  if (!input) throw new Error("Missing title input");
  await typeInto(input, "Updated title");
  try {
    await wiki.press(t("save"));
    await wiki.until(() => expect(wiki.patch).toHaveBeenCalledTimes(1));
    expect(mode(wiki, "editorVisual").getAttribute("aria-disabled")).toBe("true");
    expect(mode(wiki, "editorSource").getAttribute("aria-disabled")).toBe("true");
    await wiki.click(mode(wiki, "editorVisual"));
    expect(mode(wiki, "editorSource").getAttribute("aria-selected")).toBe("true");
  } finally {
    await act(async () => {
      release?.();
      await held;
    });
  }
});
