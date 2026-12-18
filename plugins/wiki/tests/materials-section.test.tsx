// @vitest-environment jsdom
import type { ButtonProps } from "@kaneo/plugin-sdk/ui";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  MaterialsContext,
  materialReturnTarget,
  MaterialsSection,
  useMaterials,
} from "../src/web/components/materials/materials-section.js";

function Button({ size: _size, variant: _variant, ...props }: ButtonProps) {
  return <button {...props} />;
}
function Harness({ page, count, show = true }: { page: string; count?: number; show?: boolean }) {
  const state = useMaterials(page);
  return (
    <MaterialsContext.Provider value={state}>
      <button type="button" data-bulk onClick={state.toggleAll}>
        All
      </button>
      <output>{JSON.stringify(state.sections)}</output>
      <MaterialsSection
        kind="documents"
        label="Documents"
        count={count}
        headingId="documents"
        actions={<button type="button">Add</button>}
      >
        {show && <input aria-label="Saved form" defaultValue="draft" />}
      </MaterialsSection>
      <MaterialsSection kind="tasks" label="Tasks" count={0} headingId="tasks" actions={null}>
        No tasks
      </MaterialsSection>
    </MaterialsContext.Provider>
  );
}

it("keeps manual disclosure across async counts, bulk toggles and page navigation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = async (page: string, count?: number, show = true) =>
    act(async () => root.render(<Harness page={page} count={count} show={show} />));
  function element<T extends HTMLElement>(selector: string) {
    const result = host.querySelector<T>(selector);
    if (!result) throw new Error(`Missing ${selector}`);
    return result;
  }
  const toggle = () => element<HTMLButtonElement>("#documents button");
  const content = () => element<HTMLElement>("#documents-content");
  try {
    await render("first");
    expect(host.querySelector('[data-material-kind="documents"] .wiki-material-count')).toBeNull();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().disabled).toBe(true);
    expect(content().hidden).toBe(false);
    await render("first", 0);
    expect(toggle().disabled).toBe(false);
    expect(content().hidden).toBe(true);
    await act(async () => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    const field = element<HTMLInputElement>("input");
    field.value = "unsaved";
    await act(async () => toggle().click());
    expect(content().hidden).toBe(true);
    expect(host.querySelector("input")).toBe(field);
    await act(async () => element<HTMLButtonElement>("[data-bulk]").click());
    expect(content().hidden).toBe(false);
    expect(element<HTMLElement>("#tasks-content").hidden).toBe(false);
    expect(field.value).toBe("unsaved");
    await render("first", 2);
    expect(host.querySelector('[data-material-kind="documents"] .wiki-material-count')?.textContent).toBe("2");
    await act(async () => element<HTMLButtonElement>("[data-bulk]").click());
    expect(content().hidden).toBe(true);
    await render("first");
    expect(content().hidden).toBe(false); // Retry/loading feedback remains reachable.
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().disabled).toBe(true);
    await act(async () => element<HTMLButtonElement>("[data-bulk]").click());
    expect(content().hidden).toBe(false);
    await render("first", 2);
    expect(content().hidden).toBe(true); // The prior individual choice survives recovery.
    await render("first");
    expect(host.querySelector('[data-material-kind="documents"] .wiki-material-count')).toBeNull();
    await render("second", 2);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    await render("third", 0);
    expect(content().hidden).toBe(true);
    await act(async () => element<HTMLButtonElement>(".wiki-actions button").click());
    expect(content().hidden).toBe(false);
    await act(async () => element<HTMLInputElement>("input").focus());
    const outside = element<HTMLButtonElement>("[data-bulk]");
    await act(async () => outside.focus());
    await render("third", 0, false);
    expect(document.activeElement).toBe(outside);
    await render("third", 1, true);
    await act(async () => element<HTMLInputElement>("input").focus());
    await render("third", 0, false);
    expect(document.activeElement).toBe(element<HTMLElement>("#documents"));
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("returns occurrence focus to the visible group toggle if the source row was collapsed", () => {
  const host = document.createElement("section");
  host.className = "wiki-materials";
  host.hidden = true;
  host.innerHTML =
    '<section data-material-kind="tasks"><h3 tabindex="-1"><button>Tasks</button></h3><div class="wiki-material-body" hidden><button class="origin">Find occurrence</button></div></section>';
  document.body.append(host);
  try {
    const origin = host.querySelector<HTMLElement>(".origin");
    expect(materialReturnTarget(origin)).toBe(host.querySelector("h3 button"));
    host.querySelector(".wiki-material-body")?.removeAttribute("hidden");
    expect(materialReturnTarget(origin)).toBe(origin);
    origin?.remove();
    expect(materialReturnTarget(origin)).toBeNull();
  } finally {
    host.remove();
  }
});
