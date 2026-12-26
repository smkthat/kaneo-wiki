/** Cover lookups where a valid zero, absent value and contract failure have distinct meanings. */
import pg from "pg";
import { expect, it, vi } from "vitest";
import { parseWidth } from "@local/kaneo-editor";
import { contextOffset, uniqueMatch } from "../src/server/review/positions.js";
import { runCleanup } from "../src/server/storage/assets.js";

it("preserves zero offsets and rejects missing and ambiguous anchors", () => {
  expect(uniqueMatch("here", "here")).toBe(0);
  expect(uniqueMatch("here", "absent")).toBeNull();
  expect(uniqueMatch("aaa", "aa")).toBeNull();
  expect(contextOffset("here", "here", 0, 4, 0, 4)).toBe(0);
  expect(contextOffset("here", "herehere", 0, 4, 0, 4)).toBeNull();
});

it("distinguishes a missing cleanup aggregate from an empty queue", async () => {
  const pool = new pg.Pool();
  const remove = vi.fn();
  try {
    vi.spyOn(pool, "query").mockImplementation(() => Promise.resolve({ rows: [] }));
    await expect(runCleanup(pool, { remove })).rejects.toMatchObject({ status: 503 });
    expect(remove).not.toHaveBeenCalled();
  } finally {
    await pool.end();
  }
});

it("accepts only positive pixel widths in editor attributes", () => {
  expect(parseWidth(" 48px ")).toBe(48);
  expect(parseWidth("48")).toBe(48);
  expect(parseWidth("50%")).toBeNull();
  expect(parseWidth("px")).toBeNull();
  expect(parseWidth("0px")).toBeNull();
});
