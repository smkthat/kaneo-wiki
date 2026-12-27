import { expect, it } from "vitest";
import { canCreateEntityDisplay } from "./display-policy.js";

it("permits new mentions only for users without removing user inline", () => {
  expect(canCreateEntityDisplay("user", "mention")).toBe(true);
  expect(canCreateEntityDisplay("user", "inline")).toBe(true);
  for (const kind of ["task", "page", "project"] as const) {
    expect(canCreateEntityDisplay(kind, "mention")).toBe(false);
    for (const display of ["inline", "link", "card"] as const) expect(canCreateEntityDisplay(kind, display)).toBe(true);
  }
});
