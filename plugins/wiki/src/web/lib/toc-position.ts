/** Resolve the active table of contents entry from measured heading positions. */
/** Return the current heading index or -1 when there are no headings. */
export function activeTocIndex(tops: number[], readingLine: number, atEnd: boolean) {
  if (!tops.length) return -1;
  if (atEnd) return tops.length - 1;
  let current = 0;
  for (const [i, top] of tops.entries()) {
    if (top <= readingLine) current = i;
    else break;
  }
  return current;
}

/** Include material children only after a successful scoped read confirms rows. */
export function materialTocKinds<T extends string>(
  kinds: readonly T[],
  sections: Record<T, { count: number | undefined }>,
): T[] {
  return kinds.filter((kind) => (sections[kind].count ?? 0) > 0);
}
