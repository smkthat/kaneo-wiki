// @vitest-environment jsdom
/** Exercise page selection through the mounted project, reader and editor. */
import { act } from "react";
import { expect, it } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import { wikiHref } from "../src/web/lib/navigation.js";
import { apiError, setupWikiNavigation, t, typeInto } from "./wiki-navigation-fixture.js";

it("resizes the sidebar with keyboard commands and ignores unrelated keys", async () => {
  const wiki = setupWikiNavigation("p", "a");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  const splitter = wiki.host.querySelector<HTMLHRElement>(`hr[aria-label="${t("resizePages")}"]`);
  if (!splitter) throw new Error("Missing sidebar separator");
  const key = "wiki-sidebar-width:u:w";
  const previous = localStorage.getItem(key);
  /** Send the key to the separator and report whether it consumed the event. */
  const press = async (key: string, shiftKey = false) => {
    const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
    await act(async () => {
      splitter.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  try {
    expect(await press("Home")).toBe(true);
    expect(await press("ArrowRight", true)).toBe(true);
    expect(splitter.getAttribute("aria-valuenow")).toBe("248");
    expect(await press("Tab")).toBe(false);
    expect(localStorage.getItem(key)).toBe("248");
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});

it("keeps an implicit page open while the tree reorders during a review, and reselects from the tree after refresh", async () => {
  const wiki = setupWikiNavigation("p");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  expect(location.hash).toBe("#project=p");

  await wiki.press(t("reviewComment"));
  const field = () => document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t("reviewAddComment")}"]`);
  await wiki.until(() => expect(field()).toBeTruthy());
  const comment = field();
  if (!comment) throw new Error("Missing review composer");
  await typeInto(comment, "Check the routing section");
  const original = wiki.pages.get("p");
  if (!original) throw new Error("Missing page fixtures");
  wiki.pages.set(
    "p",
    original.map((item) => ({ ...item, position: 1 - item.position })),
  );
  await wiki.poll("p", "pages");
  await wiki.until(() => {
    expect([...wiki.host.querySelectorAll("nav .wiki-tree-link")].map((link) => link.textContent)).toEqual([
      "Routing",
      "Overview",
    ]);
    wiki.expectDocument("Overview");
    expect(field()?.value).toBe("Check the routing section");
  });
  expect(location.hash).toBe("#project=p");
  expect(wiki.post).not.toHaveBeenCalled();

  await wiki.refresh();
  await wiki.until(() => wiki.expectDocument("Routing"));
  expect(location.hash).toBe("#project=p");
  expect(field()).toBeNull();

  wiki.pages.set(
    "p",
    original.filter((item) => item.id !== "b"),
  );
  await wiki.poll("p", "pages");
  await wiki.until(() => wiki.expectDocument("Overview"));
  expect(location.hash).toBe("#project=p");
});

it("pins the implicit editor to its page until cancel when that page leaves the tree", async () => {
  const wiki = setupWikiNavigation("p");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  /** Read the title in the open Markdown editor. */
  const editorTitle = () => wiki.host.querySelector<HTMLInputElement>("form input[aria-required]")?.value;
  await wiki.until(() => expect(editorTitle()).toBe("Overview"));

  const routing = wiki.pages.get("p")?.find(({ id }) => id === "b");
  if (!routing) throw new Error("Missing Routing page");
  wiki.pages.set("p", [routing]);
  await wiki.poll("p", "pages");
  await wiki.until(() => {
    expect([...wiki.host.querySelectorAll("nav .wiki-tree-link")].map((link) => link.textContent)).toEqual(["Routing"]);
    expect(editorTitle()).toBe("Overview");
    expect(wiki.host.querySelector('a[aria-current="page"]')).toBeNull();
  });
  expect(wiki.post).toHaveBeenCalledExactlyOnceWith("/projects/p/pages/a/sync/open?expectedWorkspaceId=w", {});
  expect(location.hash).toBe("#project=p");

  await wiki.press(t("cancel"));
  await wiki.until(() => wiki.expectDocument("Routing"));
  expect(wiki.host.querySelector(".wiki-main")?.contains(document.activeElement)).toBe(true);
  expect(location.hash).toBe("#project=p");
  expect(wiki.patch).not.toHaveBeenCalled();
});

it("keeps a removed explicit link distinct from the first available article after refresh", async () => {
  const wiki = setupWikiNavigation("p", "b");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Routing"));
  expect(location.hash).toBe("#project=p&page=b");

  const readPage = wiki.fixture.readPage;
  wiki.fixture.readPage = async () => {
    throw apiError(503);
  };
  await wiki.poll("p", "page", "b");
  await wiki.until(() => {
    expect(wiki.host.querySelector(".wiki-main [role=status]")?.textContent).toBe(t("liveLastSaved"));
    wiki.expectDocument("Routing");
  });

  wiki.fixture.readPage = readPage;
  wiki.pages.set(
    "p",
    (wiki.pages.get("p") ?? []).filter((item) => item.id !== "b"),
  );
  await wiki.poll("p", "page", "b");
  await wiki.until(() => {
    expect(wiki.host.querySelector(".wiki-main [role=alert]")?.textContent).toBe(t("unavailable"));
    expect(wiki.host.querySelector(".wiki-main h1")).toBeNull();
    expect(wiki.button(t("editPage"))).toBeUndefined();
  });
  await wiki.refresh();
  await wiki.until(() => {
    expect(wiki.host.querySelector(".wiki-main [role=alert]")?.textContent).toBe(t("unavailable"));
    expect(wiki.host.querySelector('a[aria-current="page"]')).toBeNull();
  });
  expect(location.hash).toBe("#project=p&page=b");
  expect(wiki.patch).not.toHaveBeenCalled();
});

it("ignores an old project response when the new project has the same page ID", async () => {
  const wiki = setupWikiNavigation("p", "a");
  const readPage = wiki.fixture.readPage;
  let resolveOldProject!: (page: WikiPage) => void;
  const oldProjectPage = new Promise<WikiPage>((resolve) => {
    resolveOldProject = resolve;
  });
  wiki.fixture.readPage = (project, id) => (project === "p" ? oldProjectPage : readPage(project, id));
  await wiki.render();
  await wiki.until(() => expect(wiki.get).toHaveBeenCalledWith("/projects/p/pages/a?expectedWorkspaceId=w"));

  await wiki.press(t("project"));
  const option = () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((item) => item.textContent === "Workshop");
  await wiki.until(() => expect(option()).toBeTruthy());
  const workshop = option();
  if (!workshop) throw new Error("Missing Workshop project");
  await wiki.click(workshop);
  await wiki.until(() => wiki.expectDocument("Workshop notes"));
  expect(location.pathname + location.hash).toBe(wikiHref("w", "q"));

  await act(async () => resolveOldProject(await readPage("p", "a")));
  await wiki.until(() => wiki.expectDocument("Workshop notes"));
  expect(location.hash).toBe("#project=q");

  await wiki.refresh();
  await wiki.until(() => wiki.expectDocument("Workshop notes"));
  await wiki.press(t("editPage"));
  await wiki.until(() => {
    expect(wiki.post).toHaveBeenCalledExactlyOnceWith("/projects/q/pages/a/sync/open?expectedWorkspaceId=w", {});
    expect(wiki.host.querySelector<HTMLInputElement>("form input[aria-required]")?.value).toBe("Workshop notes");
  });
  expect(location.hash).toBe("#project=q");
});
