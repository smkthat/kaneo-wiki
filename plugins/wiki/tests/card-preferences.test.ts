import { describe, expect, it } from "vitest";
import { defaultCardView, isCardPreferences, resolveCardView } from "../src/card-preferences.js";
import { changePreference, priorityStyle, readPersonal, storageKey } from "../src/web/lib/cards/personal.js";

const fields = [
  { id: "c1", type: "text", name: "Team" },
  { id: "c2", type: "number", name: "Points" },
];
const scope = { userId: "me", workspaceId: "w", projectId: "p" };
const inherited = resolveCardView("task", fields, {
  visible: { priority: false, labels: false },
  order: ["due", "priority"],
  lines: 2,
});

describe("Wiki card preferences", () => {
  it("keeps live IDs in order, appends new ones and skips deleted or duplicate IDs", () => {
    const view = resolveCardView("task", fields, {
      order: ["custom:c1", "due", "custom:old", "due"],
      visible: { "custom:old": true, "custom:c1": true },
    });
    expect(view.order.slice(0, 3)).toEqual(["custom:c1", "due", "number"]);
    expect(view.order.at(-1)).toBe("custom:c2");
    expect(view.order.filter((id) => id === "due")).toHaveLength(1);
    expect(view.visible["custom:old"]).toBeUndefined();
    expect(view.visible["custom:c1"]).toBe(true);
    expect(view.visible["custom:c2"]).toBe(false);
    expect(view.order).not.toContain("done");
    expect(defaultCardView("user", fields)).toEqual({
      order: ["role", "email"],
      visible: { role: true, email: false },
      lines: 0,
    });
  });
  it("isolates order, visibility and inheritance", () => {
    const changed = changePreference({}, inherited, "labels", true);
    const reordered = changePreference(changed, inherited, "order", [...inherited.order].reverse());
    expect(changePreference(reordered, inherited, "order", undefined)).toEqual(changed);
    expect(changePreference(changed, inherited, "labels", false)).toEqual({});
    expect(resolveCardView("task", fields, changed, inherited)).toMatchObject({
      visible: { priority: false, labels: true },
      lines: 2,
      order: inherited.order,
    });
  });
  it("recovers usable browser settings when saved order has obsolete fields", () => {
    const raw = JSON.stringify({
      task: {
        order: ["due", "retired", "due", "custom:c1", "done", null],
        visible: { status: false },
        lines: 2,
      },
    });
    expect(readPersonal(() => raw, scope).task).toEqual({
      order: ["due", "custom:c1"],
      visible: { status: false },
      lines: 2,
    });
  });
  it("rejects foreign fields and malformed preferences", () => {
    for (const input of [
      null,
      [],
      { order: ["email"] },
      { order: ["done"] },
      { order: ["due", "due"] },
      { visible: { status: "yes" } },
      { visible: { ["__proto__"]: true } },
      { lines: 1 },
      { draft: "private" },
      { order: ["custom:/"] },
    ]) {
      expect(isCardPreferences("task", input)).toBe(false);
    }
    expect(isCardPreferences("user", { lines: 3 })).toBe(false);
    expect(
      isCardPreferences("task", {
        order: ["custom:c_2", "list"],
        visible: { done: true },
        lines: 3,
      }),
    ).toBe(true);
  });
  it("reads only validated per-scope overrides and the host icon style", () => {
    const store = new Map<string, string>();
    const read = (key: string) => store.get(key) ?? null;
    store.set(storageKey(scope), JSON.stringify({ task: { lines: 2 }, project: { lines: 9 } }));
    expect(readPersonal(read, scope)).toEqual({ task: { lines: 2 } });
    for (const key of ["userId", "workspaceId", "projectId"])
      expect(readPersonal(read, { ...scope, [key]: "other" })).toEqual({});
    expect(priorityStyle(read)).toBe("marks");
    expect(
      priorityStyle(() => {
        throw new Error("Storage unavailable");
      }),
    ).toBe("marks");
    store.set("user-preferences", JSON.stringify({ state: { priorityIconStyle: "classic" } }));
    expect(priorityStyle(read)).toBe("classic");
    store.set("user-preferences", "invalid");
    expect(priorityStyle(read)).toBe("marks");
    store.set(storageKey(scope), "null");
    expect(readPersonal(read, scope)).toEqual({});
  });
});
