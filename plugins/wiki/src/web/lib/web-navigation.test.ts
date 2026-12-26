/** Cover Wiki links, tree ordering and pagination across shifting search results. */
import { describe, expect, it, vi } from "vitest";
import type { PageSummary } from "../../contracts.js";
import { cardSelection, cardSettingsHref, wikiHref, wikiSelection } from "./navigation.js";
import { branchIds, pageForest } from "./page-tree.js";
import { fetchPages, fetchProjectPages } from "../fetchers/pages.js";

const page = (id: string, parentId: string | null, position: number): PageSummary => ({
  id,
  parentId,
  title: id,
  position,
  revision: 1,
  updatedAt: "2026-12-01T10:00:00Z",
  deletedAt: null,
});

describe("Wiki navigation", () => {
  it("encodes project and page in a recoverable workspace link", () => {
    const href = wikiHref("work space", "project&=1", "page #2");
    expect(href).toBe("/dashboard/workspace/work%20space/plugin/wiki/docs#project=project%26%3D1&page=page%20%232");
    expect(wikiSelection(new URL(href, "https://kaneo.example").hash)).toEqual({
      projectId: "project&=1",
      pageId: "page #2",
    });
  });

  it("retains the document and requested card type when settings open", () => {
    const { hash } = new URL(cardSettingsHref("w", "p&x", "page", "user"), "https://kaneo.example");
    expect(cardSelection(hash)).toBe("user");
    expect(wikiSelection(hash)).toEqual({ projectId: "p&x", pageId: "page" });
    expect(cardSelection("#project=p&cards=invalid")).toBeNull();
    expect(cardSelection("#cards=task")).toBeNull();
  });

  it("only selects a page within an explicit project", () => {
    expect(wikiSelection("#page=secret")).toEqual({
      projectId: null,
      pageId: null,
    });
    expect(wikiHref("workspace", null, "page")).toBe("/dashboard/workspace/workspace/plugin/wiki/docs");
  });
});

describe("Wiki page tree", () => {
  it("orders siblings by position and excludes a complete branch as a move target", () => {
    const forest = pageForest([
      page("appendix", null, 2),
      page("reference", "documentation", 1),
      page("examples", "documentation", 0),
      page("documentation", null, 0),
      page("sample", "examples", 0),
    ]);
    expect(forest.map(({ page }) => page.id)).toEqual(["documentation", "appendix"]);
    const [root] = forest;
    if (!root) throw new Error("Missing documentation branch");
    expect(root.children.map(({ page }) => page.id)).toEqual(["examples", "reference"]);
    expect([...branchIds(root)]).toEqual(["documentation", "reference", "examples", "sample"]);
  });

  it("keeps a page visible when a returned parent is absent", () => {
    const forest = pageForest([page("notes", "missing-parent", 0)]);
    expect(forest.map(({ page }) => page.id)).toEqual(["notes"]);
  });
});

describe("Wiki page listing", () => {
  it("reads every batch and preserves the exact search text", async () => {
    const get = vi.fn<(path: string) => Promise<number[]>>();
    get.mockResolvedValueOnce(Array.from({ length: 1_000 }, (_, i) => i));
    get.mockResolvedValueOnce([1_000]);

    expect(await fetchPages(get, "/projects/p/pages", "operator & |")).toHaveLength(1_001);
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      "/projects/p/pages?limit=1000&offset=0&q=operator+%26+%7C",
      "/projects/p/pages?limit=1000&offset=1000&q=operator+%26+%7C",
    ]);
  });
});

it.each([
  { change: "insert", search: "", tags: "x" },
  { change: "remove", search: "", tags: "x" },
  { change: "remove", search: "Payroll", tags: "" },
])("reads a stable list across a first-page $change (q=$search, tags=$tags)", async ({ change, search, tags }) => {
  const items = Array.from({ length: 1001 }, (_, i) => page(String(i), null, i));
  let requests = 0;
  const get = async (path: string) => {
    const q = new URL(path, "https://example.test").searchParams;
    const offset = Number(q.get("offset"));
    if (++requests === 2) {
      if (change === "insert") items.unshift(page("new", null, -1));
      else items.shift();
    }
    return items.slice(offset, offset + 1000);
  };
  expect(await fetchProjectPages(get, { projectId: "p", workspaceId: "w", userId: "u" }, search, { tags })).toEqual(
    items,
  );
});

it("reports an unstable label list instead of showing the same duplicated page twice", async () => {
  const full = Array.from({ length: 1000 }, (_, i) => page(String(i), null, i));
  const get = vi.fn(async (path: string) => (path.includes("offset=1000") ? full.slice(-1) : full));
  await expect(
    fetchProjectPages(get, { projectId: "p", workspaceId: "w", userId: "u" }, "", { tags: "x" }),
  ).rejects.toThrow("wiki_label_list_changed");
  expect(get.mock.calls.length).toBeLessThanOrEqual(6);
});
