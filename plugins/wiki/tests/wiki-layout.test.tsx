// @vitest-environment jsdom
import type { ButtonProps } from "@kaneo/plugin-sdk/ui";
import { act, useContext, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  WikiLayout,
  WikiReaderLayoutContext,
  WikiReaderPagesButton,
} from "../src/web/components/workspace/wiki-layout.js";
import { translate } from "./translate.js";

const key = "test-sidebar";

function Button({ size: _size, variant: _variant, ...props }: ButtonProps) {
  return <button {...props} />;
}

function CompactReaderControls() {
  const context = useContext(WikiReaderLayoutContext);
  const register = context?.register;
  useEffect(() => {
    register?.(true);
    return () => register?.(false);
  }, [register]);
  return (
    <section className="wiki-main">
      <output>{String(context?.compact)}</output>
      <WikiReaderPagesButton />
    </section>
  );
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("restores the user's width and tree after hiding the panel and reopening Wiki", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button },
    useT: () => translate("en-US"),
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = async () =>
    act(async () =>
      root.render(
        <WikiLayout storageKey={key} sidebar={() => <input defaultValue="Page" />}>
          <section className="wiki-main" />
        </WikiLayout>,
      ),
    );
  try {
    await render();
    const panel = host.querySelector<HTMLElement>(".wiki-sidebar-slot");
    const resize = host.querySelector("hr");
    const button = host.querySelector("button");
    const tree = host.querySelector("input");
    if (!panel || !resize || !button || !tree) throw new Error("Missing sidebar controls");
    expect(button.getAttribute("aria-controls")).toBe(panel.id);
    const main = host.querySelector(".wiki-main");
    await act(async () => {
      resize.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          shiftKey: true,
          bubbles: true,
        }),
      );
    });
    expect(resize.getAttribute("aria-valuenow")).toBe("272");
    await act(async () => button.click());
    expect(panel.hidden).toBe(true);
    expect(resize.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector(".wiki-main")).toBe(main);
    await act(async () => button.click());
    expect(host.querySelector("input")).toBe(tree);
    expect(resize.getAttribute("aria-valuenow")).toBe("272");
    await act(async () => button.click());
    await act(async () => root.render(null));
    await render();
    const restored = host.querySelector("button");
    expect(restored?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => restored?.click());
    expect(host.querySelector("hr")?.getAttribute("aria-valuenow")).toBe("272");
  } finally {
    await act(async () => root.unmount());
  }
});

it("uses the viewport breakpoint, replaces Pages only for the reader, and keeps its drawer trigger", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let listener: (() => void) | undefined;
  const query = {
    matches: true,
    addEventListener: (_event: string, callback: () => void) => {
      listener = callback;
    },
    removeEventListener: () => {},
  };
  vi.stubGlobal("matchMedia", () => query);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button },
    useT: () => translate("en-US"),
  });
  const sizing = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = async (reader: boolean) =>
    act(async () =>
      root.render(
        <WikiLayout storageKey={key} sidebar={() => <nav>Page tree</nav>}>
          {reader ? <CompactReaderControls /> : <section className="wiki-main">Editor</section>}
        </WikiLayout>,
      ),
    );
  try {
    await render(true);
    expect(host.querySelector<HTMLElement>(".wiki-mobile-pages-bar")?.hidden).toBe(true);
    const trigger = host.querySelector<HTMLButtonElement>(".wiki-reader-pages-button");
    if (!trigger) throw new Error("Missing reader tree trigger");
    expect(trigger.getAttribute("aria-label")).toBe("Pages");
    await act(async () => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".wiki-drawer-popup")?.textContent).toContain("Page tree");
    const close = document.querySelector<HTMLButtonElement>('.wiki-drawer-popup [aria-label="Close"]');
    await act(async () => close?.click());
    query.matches = false; // 391 viewport pixels, despite a 360px plugin container.
    await act(async () => listener?.());
    expect(host.querySelector("output")?.textContent).toBe("false");
    expect(host.querySelector<HTMLElement>(".wiki-mobile-pages-bar")?.hidden).toBe(false);
    expect(host.querySelector(".wiki-reader-pages-button")).toBeNull();
    query.matches = true;
    await act(async () => listener?.());
    await render(false);
    expect(host.querySelector<HTMLElement>(".wiki-mobile-pages-bar")?.hidden).toBe(false);
  } finally {
    await act(async () => root.unmount());
    sizing.mockRestore();
    host.remove();
  }
});
