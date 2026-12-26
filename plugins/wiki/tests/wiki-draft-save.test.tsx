// @vitest-environment jsdom
/** Exercise late manual saves across editor remounts in the same tab. */
import { act } from "react";
import { expect, it } from "vitest";
import { readDraft } from "../src/web/lib/page-draft.js";
import { apiError, setupWikiNavigation, t, typeInto } from "./wiki-navigation-fixture.js";

const key = JSON.stringify(["u", JSON.stringify(["w", "p", "a"])]);
const path = "/projects/p/pages/a?expectedWorkspaceId=w";

/** Hold the first save until the test releases it. */
async function startSave() {
  const wiki = setupWikiNavigation("p", "a");
  const patch = wiki.patch.getMockImplementation();
  if (!patch) throw new Error("Missing page save fixture");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  wiki.patch.mockImplementationOnce(async (...args) => {
    await pending;
    return patch(...args);
  });

  /** Resolve the current field again after each remount. */
  function title() {
    const field = wiki.host.querySelector<HTMLInputElement>("form input[aria-required]");
    if (!field) throw new Error("Missing draft title");
    return field;
  }

  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  await wiki.until(() => expect(title().value).toBe("Overview"));
  await typeInto(title(), "First edit");
  await wiki.press(t("save"));
  await wiki.until(() => expect(title().disabled).toBe(true));
  expect(wiki.patch).toHaveBeenCalledExactlyOnceWith(
    path,
    expect.objectContaining({ title: "First edit", expectedRevision: 1 }),
  );
  return { wiki, title, release };
}

/** Reopen the page while the original editor's request is still in flight. */
async function reopenDuringSave() {
  const pending = await startSave();
  await pending.wiki.refresh();
  await pending.wiki.until(() => expect(pending.title().value).toBe("First edit"));
  return pending;
}

it("accepts a pending save after a material update advances only the revision", async () => {
  const { wiki, release } = await startSave();
  const pages = wiki.pages.get("p");
  if (!pages) throw new Error("Missing project pages");
  wiki.pages.set(
    "p",
    pages.map((page) => (page.id === "a" ? { ...page, revision: 2 } : page)),
  );
  await wiki.poll("p", "page", "a");
  await wiki.until(() => expect(readDraft(key)?.value.expectedRevision).toBe(2));
  await act(async () => release());
  await wiki.until(() => wiki.expectDocument("First edit"));
  expect(wiki.pages.get("p")?.[0]?.revision).toBe(3);
  expect(readDraft(key)).toBeUndefined();
  expect(wiki.patch).toHaveBeenCalledTimes(1);
});

it("keeps a newer edit guarded and recoverable until reviewed and saved against the new revision", async () => {
  const { wiki, title, release } = await reopenDuringSave();
  await typeInto(title(), "Second edit");
  const newer = { title: "Second edit", content: "Notes for Overview", expectedRevision: 1 };
  expect(readDraft(key)?.value).toEqual(newer);
  await act(async () => release());
  expect(wiki.pages.get("p")?.[0]).toMatchObject({ title: "First edit", revision: 2 });
  expect(title().value).toBe("Second edit");
  expect(readDraft(key)?.value).toEqual(newer);

  const route = wiki.host.querySelector<HTMLAnchorElement>('a[href$="page=b"]');
  if (!route) throw new Error("Missing link to the other page");
  await wiki.click(route);
  await wiki.until(() =>
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(t("leaveDraft")),
  );
  const dialog = document.querySelector('[role="alertdialog"]');
  if (!dialog) throw new Error("Missing draft confirmation");
  await wiki.press(t("cancel"), dialog);
  await wiki.refresh();
  await wiki.until(() => expect(title().value).toBe("Second edit"));

  wiki.patch.mockRejectedValueOnce(apiError(409));
  await wiki.press(t("save"));
  await wiki.press(t("latestRevision"));
  await wiki.press(t("keepDraft", { number: 2 }));
  expect(wiki.patch).toHaveBeenNthCalledWith(2, path, expect.objectContaining(newer));
  expect(wiki.patch).toHaveBeenCalledTimes(2);
  await wiki.press(t("save"));
  await wiki.until(() => wiki.expectDocument("Second edit"));
  expect(wiki.patch).toHaveBeenNthCalledWith(3, path, expect.objectContaining({ ...newer, expectedRevision: 2 }));
  expect(readDraft(key)).toBeUndefined();
});

it("keeps a later edit with the same text until the author discards it", async () => {
  const { wiki, title, release } = await reopenDuringSave();
  await typeInto(title(), "Another title");
  await typeInto(title(), "First edit");
  await act(async () => release());
  expect(readDraft(key)?.value.title).toBe("First edit");
  await wiki.press(t("cancel"));
  await wiki.press(t("discardDraft"), document);
  await wiki.until(() => expect(wiki.button(t("editPage"))).toBeDefined());
  expect(readDraft(key)).toBeUndefined();
  expect(wiki.patch).toHaveBeenCalledTimes(1);
});

it("clears the submitted draft if reopening it did not change it", async () => {
  const { wiki, release } = await reopenDuringSave();
  expect(readDraft(key)?.value.title).toBe("First edit");
  await act(async () => release());
  expect(readDraft(key)).toBeUndefined();
  await wiki.render();
  expect(readDraft(key)).toBeUndefined();
  await wiki.until(() => wiki.expectDocument("First edit"));
  const route = wiki.host.querySelector<HTMLAnchorElement>('a[href$="page=b"]');
  if (!route) throw new Error("Missing link to the other page");
  await wiki.click(route);
  await wiki.until(() => wiki.expectDocument("Routing"));
  const back = wiki.host.querySelector<HTMLAnchorElement>('a[href$="page=a"]');
  if (!back) throw new Error("Missing link to the saved page");
  await wiki.click(back);
  await wiki.refresh();
  await wiki.until(() => wiki.expectDocument("First edit"));
  expect(wiki.patch).toHaveBeenCalledTimes(1);
});
