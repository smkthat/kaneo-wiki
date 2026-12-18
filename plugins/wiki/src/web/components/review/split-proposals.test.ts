import { expect, it } from "vitest";
import { splitProposals } from "./split-proposals.js";

it("submits independent formatting and text edits against the same immutable source", () => {
  const items = splitProposals("First\n\nSecond\n\nThird", "**First**\n\nSecond\n\nNew third");
  expect(items).toEqual(["**First**\n\nSecond\n\nThird", "First\n\nSecond\n\nNew third"]);
});
it("keeps the original header on independent body edits and groups mixed edits", () => {
  const header = "\ufeff---\r\ntags: []\r\n---\r\n";
  const base = "First\n\nSecond\n\nThird",
    after = "**First**\n\nSecond\n\nNew third";
  expect(splitProposals(header + base, header + after)).toEqual([
    header + "**First**\n\nSecond\n\nThird",
    header + "First\n\nSecond\n\nNew third",
  ]);
  const mixed = header.replace("[]", "[QA]") + after;
  expect(splitProposals(header + base, mixed)).toEqual([mixed]);
});
it("keeps a structural change, a source-only edit and oversize batches atomic", () => {
  expect(splitProposals("Text", "Text\n\nText")).toEqual(["Text\n\nText"]);
  expect(splitProposals("A", "<section>B</section>")).toEqual(["<section>B</section>"]);
  const source = "a\n\n".repeat(22).trim();
  const target = source.replaceAll("a", "b");
  expect(splitProposals(source, target)).toEqual([target]);
});

it.each([
  ["A\n\nB", "B\n\nA"],
  ["A\n\nAB", "AB\n\nABC"],
  ["**Same**\n\nSame", "Same\n\n**Same**"],
  ["First\n\nSecond\n\nThird", "Second\n\nThird\n\nFirst"],
  ["One two\n\nThree", "One\n\ntwo Three"],
  ["First\n\nSecond\n\nThird", "Fi\n\nrst\n\nSecond Third"],
  ["Alpha\n\nBeta", "Bet**a**\n\nAlpha"],
])("preserves moves and joins as a single proposal for %s", (source, target) => {
  expect(splitProposals(source, target)).toEqual([target]);
});

it("retains a source-formatted proposal when batching would rewrite its line breaks", () => {
  const before = "\ufeffFirst\r\n\r\nSecond\n\nThird\r\n";
  const after = before.replace("First", "**First**").replace("Third", "New third");
  expect(splitProposals(before, after)).toEqual([after]);
});
