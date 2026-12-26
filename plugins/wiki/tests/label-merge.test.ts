/** Verify raw label preservation and conflict handling in manual merges and suggestions. */
import { expect, it } from "vitest";
import { mergeManualSource } from "../src/domain/manual-source.js";
import { mergeSuggestions } from "../src/server/review/merge-suggestions.js";

const start = "\ufeff---\r\n# shared\r\n";
const end = "---\r\nBody\r\n";
const tags = "tags: ['Local']\r\n";
const remote = "tags: [Remote]\r\n";
const version = "version: 2\r\n";

it.each(["", "version: 1\r\n"])(
  "preserves the independent version on either side of a reviewed label dispute (%j)",
  (old) => {
    const base = old ? start + old + end : "\ufeffBody\r\n";
    const local = start + tags + old + end;
    const saved = start + remote + version + end;
    expect(mergeManualSource(base, saved, local)).toBeNull();
    expect(mergeManualSource(base, saved, local, true)).toBe(saved.replace(remote, tags));
    expect(mergeManualSource(base, local, saved)).toBeNull();
    expect(mergeManualSource(base, local, saved, true)).toBe(saved);
  },
);

it("merges identical label pairs when accepting suggestions in either order", () => {
  const baseContent = start + "tags: [A]\r\nversion: 1\r\n" + end;
  const label = baseContent.replace("[A]", "[QA]");
  const both = label.replace("version: 1", "version: 2");
  for (const [head, content] of [
    [label, both],
    [both, label],
  ] as const) {
    expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(both);
    expect(mergeManualSource(baseContent, head, content)).toBe(both);
  }
});

it("keeps competing comments or unsupported label fields open for manual editing", () => {
  const base = "\ufeffBody\r\n";
  const draft = start + tags + end;
  const saved = start.replace("# shared", "# another") + version + remote + end;
  expect(mergeManualSource(base, saved, draft, true)).toBeNull();
  const invalid = start + "tags: 12\r\n" + end;
  expect(mergeManualSource(base, invalid, draft, true)).toBeNull();
});

it("can remove a disputed pair without discarding the other author's version", () => {
  const base = start + "tags: [Old]\r\nversion: 1\r\n" + end;
  const removed = base.replace("tags: [Old]\r\n", "");
  const saved = start + version + remote + end;
  expect(mergeManualSource(base, saved, removed)).toBeNull();
  expect(mergeManualSource(base, saved, removed, true)).toBe(start + version + end);
  expect(mergeManualSource(base, removed, saved, true)).toBe(saved);
});

it("keeps a moved label pair when the other edit changes the version", () => {
  const baseContent = start + "tags: [Old]\r\nversion: 1\r\n" + end;
  const moved = start + "version: 1\r\ntags: [QA]\r\n" + end;
  const changed = start + "tags: [QA]\r\n" + version + end;
  const want = start + version + "tags: [QA]\r\n" + end;
  for (const [head, content] of [
    [moved, changed],
    [changed, moved],
  ] as const) {
    expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(want);
    expect(mergeManualSource(baseContent, head, content)).toBe(want);
  }
});

it("retains the draft when conflicting metadata also contains an independent comment", () => {
  const base = start + "version: 1\r\n" + tags + end;
  const draft = base.replace("version: 1", "version: 2");
  const saved = base.replace("version: 1", "version: 3 # remote");
  expect(mergeManualSource(base, saved, draft, true)).toBeNull();
  const malformed = start + "version: [" + end;
  expect(mergeManualSource(base, saved, malformed, true)).toBeNull();
});

it("transplants the raw block pair without rewriting the target's comments or delimiters", () => {
  const target = "\ufeff---  \r\nversion: '2' # keep\r\n# before\r\ntags: [old]\r\n# after\r\n---\t";
  const baseContent = target.replace("'2'", "'1'");
  const line = "tags: [old]\r\n",
    pair = "'tags':\r\n  - 'new'\r\n";
  for (const newPair of [pair, ""]) {
    const content = baseContent.replace(line, newPair),
      want = target.replace(line, newPair);
    expect(mergeManualSource(baseContent, target, content)).toBe(want);
    expect(mergeSuggestions(target, [{ baseContent, content }])).toBe(want);
  }
  const noPair = baseContent.replace(line, "");
  const want = target.replace(line, "").replace("---\t", pair + "---\t");
  expect(mergeManualSource(noPair, target.replace(line, ""), noPair.replace("---\t", pair + "---\t"))).toBe(want);
  for (const invalid of ["tags: [old] # owned\r\n", "tags: [one]\r\ntags: [two]\r\n"]) {
    const malformed = target.replace(line, invalid);
    expect(mergeManualSource(baseContent, malformed, baseContent.replace(line, pair))).toBeNull();
    expect(mergeManualSource(baseContent, target, baseContent.replace(line, invalid))).toBeNull();
    expect(() => mergeSuggestions(malformed, [{ baseContent, content: baseContent.replace(line, pair) }])).toThrow();
  }
});

it.each(["\ufeffBody\r\n", start + end])(
  "preserves an agreed first pair with a different position in %j",
  (baseContent) => {
    const labels = start + tags + end;
    const both = start + version + tags + end;
    for (const [head, content] of [
      [labels, both],
      [both, labels],
    ] as const) {
      expect(mergeManualSource(baseContent, head, content)).toBe(both);
      expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(both);
    }
  },
);

it("keeps the first header's separators when the saved plain document has a new body", () => {
  const base = "\ufeffBody\r\n";
  const draft = "\ufeff--- \r\n" + tags + "---  \r\nBody\r\n";
  const saved = "\ufeffChanged\r\n";
  const want = draft.replace("Body", "Changed");
  expect(mergeManualSource(base, saved, draft)).toBe(want);
  expect(mergeSuggestions(saved, [{ baseContent: base, content: draft }])).toBe(want);
});

it("retains published spellings for agreed assignments in order and rejects a different order", () => {
  const base = start + "tags: [QA, Docs]\r\n" + end;
  const head = start + 'tags: ["QA","Docs"]\r\n' + end;
  const change = start + "tags: [' qa ', DOCS]\r\n" + version + end;
  const expected = head.replace(end, version + end);
  expect(mergeManualSource(base, head, change)).toBe(expected);
  expect(mergeSuggestions(head, [{ baseContent: base, content: change }])).toBe(expected);
  const reordered = change.replace("' qa ', DOCS", "DOCS, ' qa '");
  expect(mergeManualSource(base, head, reordered)).toBeNull();
  expect(() => mergeSuggestions(head, [{ baseContent: base, content: reordered }])).toThrow();
});

it("applies pending labels when a peer already changed the text and edited another paragraph", () => {
  const baseContent = start + "tags: [Old]\r\n---\r\nRed river\r\n\r\nOther\r\n";
  const content = baseContent.replace("[Old]", "[Docs]").replace("Red", "Blue");
  const head = baseContent.replace("Red", "Blue").replace("Other", "Edited");
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(head.replace("[Old]", "[Docs]"));
});

it("keeps published markup and line endings when the proposal only changes metadata", () => {
  const baseContent = "---\nversion: 1\n---\n__marked__";
  const content = "---\nversion: 2\n---\n**marked**";
  const head = "---\nversion: 1\n---\n**marked**\n";
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(content + "\n");
});
