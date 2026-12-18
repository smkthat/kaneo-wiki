import { expect, it } from "vitest";
import { exportInput } from "../src/domain/assets.js";

it("defaults to the full page export", () => {
  expect(exportInput.parse({ pageId: "p" })).toEqual({
    pageId: "p",
    mode: "page",
  });
  expect(exportInput.parse({})).toEqual({ mode: "page" });
});
it("requires a specific page for an attachments export", () => {
  expect(exportInput.parse({ pageId: "p", mode: "attachments" })).toEqual({
    pageId: "p",
    mode: "attachments",
  });
  expect(exportInput.safeParse({ mode: "attachments" }).success).toBe(false);
});
