// @vitest-environment jsdom
import type { ButtonProps, SwitchProps } from "@kaneo/plugin-sdk/ui";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type CardView, defaultCardView } from "../src/card-preferences.js";
import { CardQuickMenu } from "../src/web/components/cards/quick.js";
import { CardSettings } from "../src/web/components/cards/settings.js";
import type { LeaveGuard } from "../src/web/lib/navigation.js";
import { translate } from "./translate.js";

const custom = [{ id: "p", name: "Points", type: "number" }];
const task = defaultCardView("task", custom);
const dueFirst = ["due", ...task.order.filter((key) => key !== "due")];
function preferences() {
  return {
    custom,
    views: { task },
    defaults: { task },
    versions: { task: 2 },
    persistent: true,
    loading: false,
    error: false,
    customError: false,
    overridden: vi.fn((_kind: string, _field: string) => false),
    change: vi.fn(),
    reset: vi.fn(),
    save: vi.fn(),
    reload: vi.fn(),
  };
}
let model = preferences();
vi.mock("../src/web/components/cards/preferences.js", () => ({
  useCardPreferences: () => model,
}));
vi.mock("../src/web/components/editor/entities/card-preview.js", () => ({
  CardPreview: ({ view }: { view: CardView }) => <output>{view.order.join(",")}</output>,
}));

function Button({ size: _size, variant: _variant, ...props }: ButtonProps) {
  return <button {...props} />;
}
function Switch({ checked, onCheckedChange, ...props }: SwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onCheckedChange?.(!checked)} {...props} />
  );
}
let host: HTMLElement;
let root: Root;
const guard = createRef<LeaveGuard>();
const back = vi.fn();

beforeEach(() => {
  model = preferences();
  back.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button, Switch },
    useT: () => translate("en-US"),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = async (canManage = true) =>
  act(async () => {
    root.render(
      <CardSettings projectName="Team" initialKind="task" guard={guard} canManage={canManage} onBack={back} />,
    );
  });
function button(label: string) {
  const target = Array.from(document.querySelectorAll("button")).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === label,
  );
  if (!target) throw new Error(`Missing button: ${label}`);
  return target;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function key(label: string, key: string) {
  const target = button(label);
  target.focus();
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
  });
}

it("moves hidden custom fields with the keyboard without changing their visibility", async () => {
  await render(false);
  expect(host.textContent).not.toContain("Card defaults");
  await key("Move Points", "Home");
  expect(model.change).toHaveBeenLastCalledWith("task", "order", ["custom:p", ...task.order.slice(0, -1)]);
  expect(model.change).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(button("Move Points"));
  await key("Move Task number", "ArrowDown");
  expect(model.change).toHaveBeenLastCalledWith("task", "order", ["person", "number", ...task.order.slice(2)]);
  expect(guard.current).toBeNull();
});
it("offers tap moves and can clear only the order override even when defaults now match", async () => {
  model.overridden.mockImplementation((_kind, field) => field === "order");
  await render();
  await click("Move Due date");
  await click("Move to end");
  expect(model.change).toHaveBeenLastCalledWith("task", "order", [...task.order.filter((key) => key !== "due"), "due"]);
  await click("Reset order");
  expect(model.change).toHaveBeenLastCalledWith("task", "order", undefined);
  expect(model.reset).not.toHaveBeenCalled();
});
it("stages project edits, keeps their original version across refresh, and preserves a conflicted draft", async () => {
  await render();
  await click("Card defaults");
  await key("Move Due date", "Home");
  expect(host.querySelector("output")?.textContent).toBe(dueFirst.join(","));
  expect(guard.current?.messageKey).toBe("cardDiscardDraft");
  expect(model.change).not.toHaveBeenCalled();
  model.save.mockRejectedValueOnce(new Error("conflict"));
  await click("Save");
  expect(model.save).toHaveBeenCalledWith("task", expect.objectContaining({ order: dueFirst }), 2);
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  model.versions.task = 3;
  await render();
  expect(host.querySelector("output")?.textContent).toBe(dueFirst.join(","));
  await click("Wiki");
  expect(back).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
  await act(async () => {
    document.querySelector<HTMLButtonElement>("[data-wiki-cancel]")?.click();
  });
  expect(guard.current).toBeTruthy();
  await act(async () => guard.current?.discard());
  expect(guard.current).toBeNull();
  expect(host.querySelector("output")?.textContent).toBe(task.order.join(","));
});
it("never saves when the project read failed", async () => {
  model.error = true;
  await render();
  await click("Card defaults");
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.querySelectorAll('[role="switch"]')).toHaveLength(0);
  expect(model.save).not.toHaveBeenCalled();
});
it("keeps personal toggles usable without losing stored custom field positions on a failed field read", async () => {
  model.customError = true;
  model.custom = [];
  model.views.task = defaultCardView("task", []);
  model.overridden.mockReturnValue(true);
  await render();
  expect(host.querySelector(".wiki-card-grip")).toBeNull();
  expect(host.querySelector('[aria-label="Reset order"]')).toBeNull();
  expect(button("Reset").disabled).toBe(true);
  await click("Due date");
  expect(model.change).toHaveBeenLastCalledWith("task", "due", false);
  await click("Card defaults");
  expect(button("Save").disabled).toBe(true);
});
it("keeps the staged view through a failed reload, then clears the guard after a successful reload", async () => {
  await render();
  await click("Card defaults");
  await key("Move Due date", "Home");
  model.versions.task++;
  await render();
  expect(button("Save").disabled).toBe(true);
  model.reload.mockRejectedValueOnce(new Error("offline"));
  await click("Reload");
  expect(host.querySelector("output")?.textContent).toBe(dueFirst.join(","));
  expect(guard.current).toBeTruthy();
  await click("Reload");
  expect(host.querySelector("output")?.textContent).toBe(task.order.join(","));
  expect(guard.current).toBeNull();
});
it("uses the same field IDs and line choices from the quick menu", async () => {
  const open = vi.fn();
  await act(async () => root.render(<CardQuickMenu onSettings={open} />));
  await click("Card display");
  await click("Points");
  expect(model.change).toHaveBeenLastCalledWith("task", "custom:p", true);
  await click("2 lines");
  expect(model.change).toHaveBeenLastCalledWith("task", "lines", 2);
  await click("All settings");
  expect(open).toHaveBeenCalledWith("task");
});
