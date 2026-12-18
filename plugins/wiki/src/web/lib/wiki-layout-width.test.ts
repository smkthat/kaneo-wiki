import { describe, expect, it } from "vitest";
import { sidebarWidth } from "./wiki-layout-width.js";

describe("sidebarWidth", () => {
  it("leaves room for the document in a narrow container", () => {
    expect(sidebarWidth(420, 608)).toBe(288);
    expect(sidebarWidth(420, 700)).toBe(380);
  });
  it("clamps the width and handles an invalid saved value", () => {
    expect(sidebarWidth(100, 1200)).toBe(216);
    expect(sidebarWidth(900, 1200)).toBe(420);
    expect(sidebarWidth(Number.NaN, 1200)).toBe(240);
  });
  it("keeps the selected width when there is enough room", () => {
    expect(sidebarWidth(350, 1200)).toBe(350);
  });
});
