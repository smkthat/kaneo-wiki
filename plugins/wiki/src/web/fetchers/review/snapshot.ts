import type { ApiClient } from "@kaneo/plugin-sdk/web";
import type { ReviewChanges, ReviewThread, ReviewSuggestion } from "../../../shared/review/contracts.js";
import { authorizedRead } from "../../lib/wiki-data.js";

async function all<T extends { id: string }>(api: ApiClient, path: string, limit: number) {
  const result = new Map<string, T>();
  for (let offset = 0; ; offset += limit) {
    const list = await api.get<T[]>(`${path}?limit=${limit}&offset=${offset}`);
    for (const item of list) result.set(item.id, item);
    if (list.length < limit) return [...result.values()];
  }
}

export type Summary = {
  revision: number;
  pending: number;
  anchors: Pick<ReviewThread, "id" | "mappedAnchor">[];
};
export type Snapshot = {
  changes: ReviewChanges;
  threads: ReviewThread[];
  suggestions: ReviewSuggestion[];
};
export class ConcurrentReviewChange extends Error {}

function sameThreads(a: ReviewChanges, b: ReviewChanges) {
  return a.threads === b.threads && a.revision === b.revision;
}

export async function loadSnapshot(
  api: ApiClient,
  path: string,
  previous: Snapshot | null | undefined,
  revoke: () => void,
) {
  const markers = () => authorizedRead(api.get<ReviewChanges>(`${path}/changes`), revoke);
  const changes = await markers();
  if (!changes) return null;
  const keepThreads = previous && sameThreads(previous.changes, changes);
  const keepSuggestions = previous && previous.changes.suggestions === changes.suggestions;
  if (keepThreads && keepSuggestions) return previous;
  // Each denial must purge the cache even if a sibling failed offline first.
  const [threads, suggestions] = await Promise.all([
    keepThreads ? previous.threads : authorizedRead(all<ReviewThread>(api, `${path}/threads`, 100), revoke),
    keepSuggestions
      ? previous.suggestions
      : authorizedRead(all<ReviewSuggestion>(api, `${path}/suggestions`, 50), revoke),
  ]);
  if (!threads || !suggestions) return null;
  // A concurrent write can shift offsets and leave a mixed page of results.
  // Preserve the last confirmed snapshot and retry once on a fresh marker.
  const after = await markers();
  if (!after) return null;
  if (!sameThreads(changes, after) || changes.suggestions !== after.suggestions)
    throw new ConcurrentReviewChange("Wiki review changed while loading");
  return { changes, threads, suggestions };
}
