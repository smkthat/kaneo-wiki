// @vitest-environment jsdom
import type { ButtonProps, SwitchProps } from "@kaneo/plugin-sdk/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectRef } from "../src/contracts.js";
import { WikiSettingsPanel } from "../src/web/components/cards/panel.js";
import { CardProvider } from "../src/web/components/cards/preferences.js";
import { CardSettings } from "../src/web/components/cards/settings.js";
import type { LeaveGuard } from "../src/web/lib/navigation.js";
import { translate } from "./translate.js";

const scope = { workspaceId: "workshop", projectId: "tools", userId: "reader" };
const project = { id: scope.projectId, name: "Tools", workspaceId: scope.workspaceId };
const other = { id: "training & docs", name: "Training", workspaceId: scope.workspaceId };
const docsPath = "/dashboard/workspace/workshop/plugin/wiki/docs";
const initialUrl = window.location.href;
const getKaneo = vi.fn();
const guard = createRef<LeaveGuard>();
let host: HTMLElement;
let root: Root;
let client: QueryClient;

/** Supplies the host's native button behavior to Wiki and Base UI. */
function Button({ size: _size, variant: _variant, ...props }: ButtonProps) {
  return <button {...props} />;
}

/** Supplies the host's switch semantics without host styling. */
function Switch({ checked, onCheckedChange, ...props }: SwitchProps) {
  return (
    <button {...props} type="button" role="switch" aria-checked={checked} onClick={() => onCheckedChange?.(!checked)} />
  );
}

beforeEach(() => {
  getKaneo.mockReset().mockResolvedValue([{ id: "points", name: "Points", type: "number", projectId: project.id }]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    ui: { Button, Switch, Skeleton: "span", Spinner: "span" },
    useT: () => translate("en-US"),
    useCurrentUser: () => ({ id: scope.userId }),
    useKaneoApi: () => ({ get: getKaneo }),
    usePluginApi: () => ({ get: async () => ({}) }),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  localStorage.clear();
  window.history.replaceState(null, "", initialUrl);
  vi.unstubAllGlobals();
});

/** Mounts a settings entry or page with its actual query and preference hooks. */
async function render(content: ReactNode) {
  await act(async () => root.render(<QueryClientProvider client={client}>{content}</QueryClientProvider>));
}

/** Finds a native button by the label exposed to the user. */
function button(name: string, scope: ParentNode = document) {
  const found = [...scope.querySelectorAll("button")].find(
    (item) => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`Missing button: ${name}`);
  return found;
}

/** Flushes the notifications React Query queues after a read settles. */
async function settleReads() {
  await vi.waitFor(() => expect(client.isFetching()).toBe(0), { interval: 5 });
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Delivers a key press to a focused native control. */
async function press(target: HTMLElement, key: string, modifiers: KeyboardEventInit = {}) {
  await act(async () => {
    target.focus();
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }));
  });
}

/** Reads the keyboard handles in rendered list order. */
function fieldOrder() {
  return [...host.querySelectorAll('li > button[aria-haspopup="dialog"]')].map((grip) =>
    grip.getAttribute("aria-label"),
  );
}

it("keeps card settings closed while projects load or fail, then opens the selected project after retry", async () => {
  let rejectRead!: (reason: Error) => void;
  const pending = new Promise<ProjectRef[]>((_, reject) => {
    rejectRead = reject;
  });
  getKaneo
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce([project, other, { ...other, id: "external", name: "External", workspaceId: "elsewhere" }]);
  // Give jsdom the destination path so it can observe the real hash navigation.
  window.history.replaceState(null, "", docsPath);
  await render(<WikiSettingsPanel workspaceId={scope.workspaceId} />);
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Loading");
  expect(host.querySelector("button")).toBeNull();
  await act(async () => {
    rejectRead(new Error("Offline"));
    await settleReads();
  });
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.querySelector('[role="combobox"]')).toBeNull();
  await act(async () => {
    button("Try again").click();
    await settleReads();
  });
  expect(button("Card display", host).disabled).toBe(true);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(getKaneo.mock.calls).toEqual([["/project?workspaceId=workshop"], ["/project?workspaceId=workshop"]]);

  const picker = button("Wiki project", host);
  await press(picker, "ArrowDown");
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(options.map((option) => option.textContent)).toEqual(["Select a project", "Tools", "Training"]);
  const selected = options.find((option) => option.textContent === "Training");
  if (!selected) throw new Error("Missing Training option");
  await press(selected, "Enter");
  expect(picker.textContent).toContain("Training");
  expect(button("Card display", host).disabled).toBe(false);
  await act(async () => button("Card display", host).click());
  expect(window.location.hash).toBe("#project=training%20%26%20docs&cards=task");
});

it("opens card display for a sole project without requiring a selection", async () => {
  getKaneo.mockResolvedValueOnce([project]);
  window.history.replaceState(null, "", docsPath);
  await render(<WikiSettingsPanel workspaceId={scope.workspaceId} />);
  await act(settleReads);
  expect(button("Card display", host).disabled).toBe(false);
  expect(button("Wiki project", host).textContent).toContain("Tools");
  await act(async () => button("Card display", host).click());
  expect(window.location.hash).toBe("#project=tools&cards=task");
});

it("offers no card display action when the workspace has no projects", async () => {
  getKaneo.mockResolvedValueOnce([]);
  await render(<WikiSettingsPanel workspaceId={scope.workspaceId} />);
  await act(settleReads);
  expect(host.textContent).toContain("You don’t have access to any projects in this workspace.");
  expect(host.querySelector("button")).toBeNull();
});

it("cancels the move without exiting settings when Escape reaches the opening grip", async () => {
  const back = vi.fn();
  await render(
    <CardProvider scope={scope} allowed settings>
      <CardSettings projectName="Tools" canManage={false} initialKind="task" guard={guard} onBack={back} />
    </CardProvider>,
  );
  await act(settleReads);
  const initial = fieldOrder();
  const grip = button("Move Task number");
  await act(async () => {
    grip.focus();
    grip.click();
  });
  expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  await press(grip, "Escape");
  expect(back).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(fieldOrder()).toEqual(initial);
  expect(document.activeElement).toBe(grip);
  await press(grip, "Escape");
  expect(back).toHaveBeenCalledOnce();
});

it("persists keyboard moves across reopen and restores the default order and first grip focus", async () => {
  const settings = () => (
    <CardProvider scope={scope} allowed settings>
      <CardSettings projectName="Tools" canManage={false} initialKind="task" guard={guard} onBack={vi.fn()} />
    </CardProvider>
  );
  await render(settings());
  await act(settleReads);
  expect(fieldOrder().at(-1)).toBe("Move Points");
  const initial = fieldOrder();
  const points = button("Move Points");
  await press(points, "ArrowDown");
  expect(fieldOrder()).toEqual(initial);
  await act(async () => {
    points.focus();
    points.click();
  });
  const menu = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!menu) throw new Error("Missing field move dialog");
  expect(menu.textContent).toContain(`Position ${initial.length} of ${initial.length}`);
  expect(button("Move down", menu).disabled).toBe(true);
  expect(button("Move to end", menu).disabled).toBe(true);
  await act(async () => button("Close", menu).click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(fieldOrder()).toEqual(initial);
  await press(points, "Home", { ctrlKey: true });
  expect(fieldOrder()).toEqual(initial);
  await press(points, "Home");
  expect(fieldOrder()).toEqual(["Move Points", ...initial.slice(0, -1)]);
  expect(document.activeElement).toBe(points);
  expect([...host.querySelectorAll('[role="status"]')].map((status) => status.textContent)).toContain(
    `Points, position 1 of ${initial.length}`,
  );
  await press(points, "ArrowUp");
  expect(fieldOrder().at(0)).toBe("Move Points");
  await press(points, "End");
  expect(fieldOrder()).toEqual(initial);
  expect(document.activeElement).toBe(points);

  await press(button("Move Task number"), "End");
  const saved = [...initial.slice(1), "Move Task number"];
  expect(fieldOrder()).toEqual(saved);
  await render(null);
  expect(fieldOrder()).toEqual([]);
  await render(settings());
  await act(settleReads);
  expect(fieldOrder()).toEqual(saved);
  await act(async () => {
    button("Reset order").click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  expect(fieldOrder()).toEqual(initial);
  expect(document.activeElement).toBe(button("Move Task number"));
  await render(null);
  await render(settings());
  await act(settleReads);
  expect(fieldOrder()).toEqual(initial);
});
