import { taggedSourceBoundary } from "../domain/tags.js";
import { taskOccurrences } from "../domain/task-occurrences.js";
import { inspectWikiBody } from "../web/editor/markdown.js";

export function taskBody(source: string) {
  try {
    return taggedSourceBoundary(source).body;
  } catch {
    return null;
  }
}

export function inspectTaskBody(body: string | null) {
  const doc = body === null ? null : inspectWikiBody(body);
  return doc ? taskOccurrences(doc) : null;
}

export function publishedTaskOccurrences(source: string) {
  return inspectTaskBody(taskBody(source)) ?? [];
}
