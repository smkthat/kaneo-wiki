// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useWikiNavigation, wikiHref } from "../src/web/lib/navigation.js";
import { apiError, setupWikiNavigation, t, typeInto } from "./wiki-navigation-fixture.js";

let navigation: ReturnType<typeof useWikiNavigation>;
function Page({ match }: { match: string }) {
  const current = useWikiNavigation("w");
  useEffect(() => {
    navigation = current;
  }, [current]);
  return (
    <div className="wiki-task-panel">
      <a href={match}>Matches</a>
    </div>
  );
}

function traverse(direction: "back" | "forward") {
  return new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
    history[direction]();
  });
}

it.each(["back", "forward"] as const)(
  "keeps the draft on cancel and guards repeated task links and %s traversal",
  async (direction) => {
    const page = wikiHref("w", "p", "a"),
      match = page + "&task=t";
    history.replaceState(null, "", direction === "back" ? page : match);
    history.pushState(null, "", direction === "back" ? match : page);
    if (direction === "forward") await traverse("back");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div"),
      root = createRoot(host);
    document.body.append(host);
    const discard = vi.fn();
    const click = () => act(async () => host.querySelector("a")?.click());
    try {
      await act(async () => root.render(<Page match={match} />));
      navigation.guard.current = { messageKey: "leaveDraft", discard };
      await click();
      expect(navigation.pending?.messageKey).toBe("leaveDraft");
      await act(async () => navigation.cancelLeave());
      expect(discard).not.toHaveBeenCalled();
      await act(async () => traverse(direction));
      expect(navigation.pending?.messageKey).toBe("leaveDraft");
      expect(location.hash).toContain("&task=t");
      await act(async () => navigation.cancelLeave());
      await click();
      const accepted = navigation.location;
      await act(async () => navigation.discardAndLeave());
      expect(navigation.location).not.toBe(accepted);
      expect(discard).toHaveBeenCalledTimes(1);
      expect(location.hash).toContain("&task=t");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);

it("retains a draft through a filtered search, cancelled navigation, refresh and access revocation", async () => {
  const wiki = setupWikiNavigation("p", "a");
  /** Read the real Markdown form's title field. */
  const titleField = () => wiki.host.querySelector<HTMLInputElement>("form input[aria-required]");
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Overview"));
  await wiki.press(t("editPage"));
  await wiki.until(() => expect(titleField()?.value).toBe("Overview"));
  const title = titleField();
  if (!title) throw new Error("Missing draft title");
  await typeInto(title, "Unpublished overview");

  const search = wiki.host.querySelector<HTMLInputElement>(`input[aria-label="${t("search")}"]`);
  if (!search) throw new Error("Missing search field");
  await wiki.click(search);
  await wiki.press("Guides");
  await wiki.until(() => expect(wiki.host.querySelector(".wiki-search-result")?.textContent).toBe("Routing"));
  wiki.fixture.failSearch = true;
  await typeInto(search, " Rout ");
  const sidebar = wiki.host.querySelector("aside");
  if (!sidebar) throw new Error("Missing Wiki pages sidebar");
  /** Count search requests that include both active filters. */
  const matchingSearches = () =>
    wiki.get.mock.calls.filter(([path]) => {
      const url = new URL(path, location.origin);
      return (
        url.pathname === "/projects/p/pages" &&
        url.searchParams.get("q") === "Rout" &&
        url.searchParams.get("tags") === "guides"
      );
    });
  await wiki.until(() => {
    expect(matchingSearches()).toHaveLength(1);
    expect(wiki.button(t("retry"), sidebar)).toBeTruthy();
  });
  expect(titleField()?.value).toBe("Unpublished overview");
  expect(location.hash).toBe("#project=p&page=a");
  wiki.fixture.failSearch = false;
  await wiki.press(t("retry"), sidebar);
  await wiki.until(() => expect(wiki.host.querySelector(".wiki-search-result")?.textContent).toBe("Routing"));
  expect(matchingSearches()).toHaveLength(2);

  const route = wiki.host.querySelector<HTMLAnchorElement>(".wiki-search-result");
  if (!route) throw new Error("Missing filtered page link");
  await wiki.click(route);
  await wiki.until(() =>
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(t("leaveDraft")),
  );
  const confirm = document.querySelector('[role="alertdialog"]');
  if (!confirm) throw new Error("Missing draft confirmation");
  await wiki.press(t("cancel"), confirm);
  await wiki.until(() => expect(document.activeElement).toBe(route));
  expect(location.hash).toBe("#project=p&page=a");
  expect(titleField()?.value).toBe("Unpublished overview");
  expect(wiki.patch).not.toHaveBeenCalled();

  await wiki.refresh();
  await wiki.until(() => expect(titleField()?.value).toBe("Unpublished overview"));
  expect(location.hash).toBe("#project=p&page=a");
  expect(wiki.post).toHaveBeenCalledExactlyOnceWith("/projects/p/pages/a/sync/open?expectedWorkspaceId=w", {});

  wiki.fixture.canRead = false;
  await wiki.poll("p", "access");
  await wiki.until(() => {
    expect(wiki.host.querySelector(".wiki-main [role=alert]")?.textContent).toBe(t("projectUnavailable"));
    expect(titleField()).toBeNull();
    expect(wiki.button(t("editPage"))).toBeUndefined();
  });
  expect(location.hash).toBe("#project=p&page=a");
  wiki.fixture.canRead = true;
  wiki.fixture.canWrite = false;
  await wiki.poll("p", "access");
  await wiki.until(() => {
    wiki.expectDocument("Overview");
    expect(titleField()).toBeNull();
    expect(wiki.button(t("editPage"))).toBeUndefined();
  });
  wiki.fixture.canWrite = true;
  await wiki.poll("p", "access");
  await wiki.until(() => expect(titleField()?.value).toBe("Unpublished overview"));

  const link = wiki.host.querySelector<HTMLAnchorElement>('a[href$="page=b"]');
  if (!link) throw new Error("Missing Routing page link");
  await wiki.click(link);
  await wiki.press(t("discardDraft"), document);
  await wiki.until(() => wiki.expectDocument("Routing"));
  expect(location.hash).toBe("#project=p&page=b");
  expect(wiki.patch).not.toHaveBeenCalled();

  await wiki.press(t("editPage"));
  await wiki.until(() => expect(titleField()?.value).toBe("Routing"));
  const routing = titleField();
  if (!routing) throw new Error("Missing Routing title field");
  await typeInto(routing, "Updated routing");
  await wiki.press(t("save"));
  await wiki.until(() => wiki.expectDocument("Updated routing"));
  expect(wiki.patch).toHaveBeenCalledExactlyOnceWith(
    "/projects/p/pages/b?expectedWorkspaceId=w",
    expect.objectContaining({ title: "Updated routing", content: "Notes for Routing", expectedRevision: 1 }),
  );
  expect(location.hash).toBe("#project=p&page=b");
});

it("retries the editor connection for the selected page and returns keyboard focus to its heading", async () => {
  const wiki = setupWikiNavigation("p", "b");
  wiki.post.mockRejectedValueOnce(apiError(503));
  await wiki.render();
  await wiki.until(() => wiki.expectDocument("Routing"));
  await wiki.press(t("editPage"));
  await wiki.until(() =>
    expect(wiki.host.querySelector(".wiki-main [role=alert]")?.textContent).toBe(t("liveNoConnection")),
  );
  await wiki.press(t("retry"));
  await wiki.until(() =>
    expect(wiki.host.querySelector<HTMLInputElement>("form input[aria-required]")?.value).toBe("Routing"),
  );
  expect(wiki.post.mock.calls).toEqual([
    ["/projects/p/pages/b/sync/open?expectedWorkspaceId=w", {}],
    ["/projects/p/pages/b/sync/open?expectedWorkspaceId=w", {}],
  ]);
  await wiki.press(t("cancel"));
  await wiki.until(() => {
    wiki.expectDocument("Routing");
    expect(document.activeElement).toBe(wiki.host.querySelector(".wiki-main h1"));
  });
  expect(location.hash).toBe("#project=p&page=b");
  expect(wiki.patch).not.toHaveBeenCalled();
});
