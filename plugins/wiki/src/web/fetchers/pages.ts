import { type PageSummary, projectPath } from "../../contracts.js";
import type { WikiScope } from "../lib/wiki-data.js";
const pageSize = 1000;

export async function fetchPages<T>(
  get: (path: string) => Promise<T[]>,
  path: string,
  search = "",
  filters: Record<string, string> = {},
) {
  const results: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const query = new URLSearchParams({
      ...filters,
      limit: String(pageSize),
      offset: String(offset),
    });
    if (search) query.set("q", search);
    const batch = await get(`${path}?${query}`);
    results.push(...batch);
    if (batch.length < pageSize) return results;
  }
}

export async function fetchProjectPages(
  get: (path: string) => Promise<PageSummary[]>,
  scope: WikiScope,
  search = "",
  filters: Record<string, string> = {},
) {
  const read = () =>
    fetchPages(get, projectPath(scope.projectId) + "/pages", search, {
      ...filters,
      expectedWorkspaceId: scope.workspaceId,
    });
  let results = await read();
  if ((!filters.tags && !search) || results.length < pageSize) return results;
  // Offset pagination can skip a page after a concurrent detach. Confirm a
  // multi-batch search result with a second identical read before showing it.
  for (let attempt = 0; attempt < 2; attempt++) {
    const next = await read();
    if (
      next.length < pageSize ||
      (next.length === results.length &&
        next.every((page, index) => page.id === results[index]?.id) &&
        new Set(next.map((page) => page.id)).size === next.length)
    )
      return next;
    results = next;
  }
  throw new Error("wiki_label_list_changed");
}
