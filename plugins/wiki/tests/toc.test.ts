import { expect, it } from "vitest";
import { activeTocIndex, materialTocKinds } from "../src/web/toc-position.js";

it("selects the heading above the reading line", () => {
  expect(activeTocIndex([-100, 40, 300], 48, false)).toBe(1);
  expect(activeTocIndex([80, 300], 48, false)).toBe(0);
});
it("selects the materials section at the end of the document", () => {
  expect(activeTocIndex([-300, 100, 300], 48, true)).toBe(2);
  expect(activeTocIndex([100], 48, false)).toBe(0);
});
it("handles an empty list of entries", () => {
  expect(activeTocIndex([], 48, false)).toBe(-1);
});

it("offers only confirmed non-empty material children and clears failed reads", () => {
  const kinds = ["documents", "tasks", "attachments"] as const;
  expect(
    materialTocKinds(kinds, {
      documents: { count: undefined },
      tasks: { count: 0 },
      attachments: { count: undefined },
    }),
  ).toEqual([]);
  expect(
    materialTocKinds(kinds, {
      documents: { count: 2 },
      tasks: { count: undefined },
      attachments: { count: 1 },
    }),
  ).toEqual(["documents", "attachments"]);
  expect(
    materialTocKinds(kinds, {
      documents: { count: undefined },
      tasks: { count: 3 },
      attachments: { count: 0 },
    }),
  ).toEqual(["tasks"]);
});
