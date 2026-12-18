// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProjectPicker } from "../src/web/components/workspace/wiki-sidebar.js";
import { translate } from "./translate.js";

it("opens the welcome picker with the keyboard, selects a project and dismisses with Escape", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button" },
    useT: () => translate("en-US"),
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onProject = vi.fn();
  const press = async (target: HTMLElement, key: string) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  };
  try {
    await act(async () =>
      root.render(
        <div className="wiki-empty-document">
          <ProjectPicker
            projects={[
              {
                id: "training",
                name: "Training",
                workspaceId: "workspace",
                slug: "training",
              },
            ]}
            projectId={null}
            onProject={onProject}
          />
        </div>,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>(".wiki-project-picker");
    if (!trigger) throw new Error("Missing project picker");
    await act(async () => trigger.focus());
    await press(trigger, "ArrowDown");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const option =
      document.querySelector<HTMLElement>('[role="option"][data-value="training"]') ??
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
        (node) => node.textContent === "Training",
      );
    if (!option) throw new Error("Missing project option");
    await act(async () => option.focus());
    await press(option, "Enter");
    expect(onProject).toHaveBeenCalledWith("training");
    await press(trigger, "ArrowDown");
    const popup = document.querySelector<HTMLElement>('[role="listbox"]');
    if (!popup) throw new Error("Missing project dropdown");
    await press(popup, "Escape");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
