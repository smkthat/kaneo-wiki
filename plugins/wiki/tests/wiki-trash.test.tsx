// @vitest-environment jsdom
/** Verify trash permissions, restore requests, navigation and focus in the mounted workspace. */
import { act } from "react";
import { expect, it, vi } from "vitest";
import { wikiHref } from "../src/web/lib/navigation.js";
import { apiError, fixturePage, setupWikiNavigation, t } from "./wiki-navigation-fixture.js";

/** Start at the reader and open trash with two recoverable documents. */
async function openTrash(canWrite = true, previousPage?: string) {
  const wiki = setupWikiNavigation("p", "a");
  if (previousPage) {
    history.replaceState(null, "", wikiHref("w", "p", previousPage));
    history.pushState(null, "", wikiHref("w", "p", "a"));
  }
  const deletedAt = "2026-12-02T10:00:00Z";
  let deleted = [
    { ...fixturePage("child", "Deleted notes", 0, "a"), deletedAt },
    { ...fixturePage("orphan", "Orphaned guide", 2, "missing-parent"), deletedAt },
  ];
  wiki.fixture.canWrite = canWrite;
  wiki.fixture.readTrash = vi.fn(async () => deleted);
  await wiki.render();
  await wiki.press(t("trash"));
  const panel = wiki.host.querySelector<HTMLElement>("section[aria-labelledby]");
  if (!panel) throw new Error("Missing trash panel");
  await wiki.until(() => expect(panel.querySelector("li")?.textContent).toContain("Deleted notes"));

  /** Apply a successful synthetic restore without bypassing the UI's cache and routing. */
  function restore(id: string, parentId: string | null) {
    const record = deleted.find((item) => item.id === id);
    if (!record) throw new Error(`Missing deleted fixture: ${id}`);
    const restored = { ...record, parentId, deletedAt: null };
    deleted = deleted.filter((item) => item.id !== id);
    wiki.pages.set("p", [...(wiki.pages.get("p") ?? []), restored]);
    return restored;
  }

  return { wiki, panel, restore };
}

it("restores under an active parent and opens the returned page before its detail request finishes", async () => {
  const { wiki, panel, restore } = await openTrash();
  const readPage = wiki.fixture.readPage;
  let finishRead = () => {};
  let finishRestore = () => {};
  const read = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const save = new Promise<void>((resolve) => {
    finishRestore = resolve;
  });
  wiki.fixture.readPage = vi.fn(async (project, id) => {
    if (id === "child") await read;
    return readPage(project, id);
  });
  wiki.post.mockImplementationOnce(async () => {
    await save;
    return restore("child", "a");
  });
  wiki.get.mockClear();
  try {
    await wiki.press(t("restorePage"), panel);
    await wiki.until(() => expect(wiki.button(t("restorePage"), panel)?.disabled).toBe(true));
    expect(wiki.button(t("restoreToRoot"), panel)?.disabled).toBe(true);
    await act(async () => finishRestore());
    await wiki.until(() => {
      wiki.expectDocument("Deleted notes");
      expect(wiki.fixture.readPage).toHaveBeenCalledWith("p", "child");
    });
    expect(document.activeElement).toBe(wiki.host.querySelector("#wiki-page-heading"));
    expect(wiki.post.mock.calls).toEqual([["/projects/p/pages/child/restore?expectedWorkspaceId=w", {}]]);
    expect(wiki.get).toHaveBeenCalledWith("/projects/p/pages?expectedWorkspaceId=w&limit=1000&offset=0");
    expect(wiki.get).toHaveBeenCalledWith("/projects/p/trash?limit=1000&offset=0");
    expect(wiki.host.querySelector(".wiki-ancestry a")?.textContent).toBe("Overview");
    expect(location.hash).toBe(new URL(wikiHref("w", "p", "child"), location.origin).hash);
  } finally {
    await act(async () => {
      finishRestore();
      finishRead();
    });
  }
});

it("offers a root restore for a missing parent and retries a server error with the same request", async () => {
  const { wiki, panel, restore } = await openTrash();
  expect(panel.textContent).toContain(t("restoreFromParent"));
  wiki.post.mockRejectedValueOnce(apiError(503));
  await wiki.press(t("restoreToRoot"), panel);
  await wiki.until(() => expect(panel.querySelector('[role="alert"]')?.textContent).toBe(t("saveError")));
  expect(panel.textContent).toContain("Orphaned guide");
  expect(location.hash).toBe(new URL(wikiHref("w", "p", "a"), location.origin).hash);
  wiki.post.mockImplementationOnce(async () => restore("orphan", null));
  await wiki.press(t("restoreToRoot"), panel);
  await wiki.until(() => wiki.expectDocument("Orphaned guide"));
  expect(document.activeElement).toBe(wiki.host.querySelector("#wiki-page-heading"));
  const request = ["/projects/p/pages/orphan/restore?expectedWorkspaceId=w", { parentId: null }];
  expect(wiki.post.mock.calls).toEqual([request, request]);
  expect(panel.isConnected).toBe(false);
  expect(wiki.host.querySelector(".wiki-ancestry a")).toBeNull();
  await wiki.press(t("trash"));
  await wiki.until(() => expect(wiki.button(t("restorePage"))).toBeDefined());
  expect(wiki.button(t("restoreToRoot"))).toBeUndefined();
});

/** Hold the restore until the original trash panel has gone away. */
async function holdRestore(previousPage?: string) {
  const { wiki, panel, restore } = await openTrash(true, previousPage);
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  wiki.post.mockImplementationOnce(async () => {
    await pending;
    return restore("orphan", null);
  });
  await wiki.press(t("restoreToRoot"), panel);
  await wiki.until(() => expect(wiki.button(t("restoreToRoot"), panel)?.disabled).toBe(true));
  return { wiki, panel, release };
}

it("updates the tree without following a late restore after the user chose another page", async () => {
  const { wiki, release } = await holdRestore();
  const route = wiki.host.querySelector<HTMLAnchorElement>('a[href$="page=b"]');
  if (!route) throw new Error("Missing Routing page link");
  await wiki.click(route);
  await wiki.until(() => wiki.expectDocument("Routing"));
  const search = wiki.host.querySelector<HTMLInputElement>(`input[aria-label="${t("search")}"]`);
  if (!search) throw new Error("Missing search field");
  await act(async () => search.focus());
  await act(async () => release());
  await wiki.until(() => expect(wiki.host.querySelector('a[href$="page=orphan"]')).toBeTruthy());
  expect(location.hash).toBe("#project=p&page=b");
  wiki.expectDocument("Routing");
  expect(document.activeElement).toBe(search);
});

it("keeps a reopened trash panel active when the previous restore completes on the same route", async () => {
  const { wiki, panel, release } = await holdRestore();
  await wiki.press(t("close"), panel);
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("trash"));
  await wiki.until(() => expect(wiki.button(t("restorePage"))).toBeDefined());
  const close = wiki.button(t("close"));
  if (!close) throw new Error("Missing trash close button");
  close.focus();
  await act(async () => release());
  await wiki.until(() => expect(wiki.host.querySelector('a[href$="page=orphan"]')).toBeTruthy());
  expect(wiki.button(t("restoreToRoot"))).toBeUndefined();
  expect(wiki.button(t("restorePage"))).toBeDefined();
  expect(location.hash).toBe("#project=p&page=a");
  expect(document.activeElement).toBe(close);
});

it("ignores an old restore after Back and Forward revisit the original trash route", async () => {
  const { wiki, panel, release } = await holdRestore("b");
  await act(async () => history.back());
  await wiki.until(() => wiki.expectDocument("Routing"));
  expect(panel.isConnected).toBe(false);
  await act(async () => history.forward());
  await wiki.until(() => expect(wiki.button(t("restorePage"))).toBeDefined());
  const close = wiki.button(t("close"));
  if (!close) throw new Error("Missing revisited trash close button");
  close.focus();
  await act(async () => release());
  await wiki.until(() => expect(wiki.host.querySelector('a[href$="page=orphan"]')).toBeTruthy());
  expect(location.hash).toBe("#project=p&page=a");
  expect(wiki.button(t("restorePage"))).toBeDefined();
  expect(wiki.button(t("restoreToRoot"))).toBeUndefined();
  expect(document.activeElement).toBe(close);
});

it("lists trash without write controls for a read-only user and returns focus on close", async () => {
  const { wiki, panel } = await openTrash(false);
  expect([...panel.querySelectorAll("li")].map((row) => row.textContent)).toEqual([
    expect.stringContaining("Deleted notes"),
    expect.stringContaining("Orphaned guide"),
  ]);
  expect(wiki.button(t("restorePage"), panel)).toBeUndefined();
  expect(wiki.button(t("restoreToRoot"), panel)).toBeUndefined();
  expect(panel.textContent).not.toContain(t("restoreFromParent"));
  await wiki.press(t("close"), panel);
  await wiki.until(() => wiki.expectDocument("Overview"));
  // Without a layout engine the trash trigger has no client rects, so focus falls back to the reader heading.
  expect(document.activeElement).toBe(wiki.host.querySelector("#wiki-page-heading"));
  expect(wiki.post).not.toHaveBeenCalled();
});

it("retries a failed trash read and shows an empty list after recovery", async () => {
  const wiki = setupWikiNavigation("p", "a");
  wiki.fixture.readTrash = vi.fn().mockRejectedValueOnce(apiError(503)).mockResolvedValueOnce([]);
  await wiki.render();
  await wiki.press(t("trash"));
  await wiki.press(t("retry"));
  await wiki.until(() => expect(wiki.host.querySelector(".wiki-main")?.textContent).toContain(t("trashEmpty")));
  expect(wiki.fixture.readTrash).toHaveBeenCalledTimes(2);
});
