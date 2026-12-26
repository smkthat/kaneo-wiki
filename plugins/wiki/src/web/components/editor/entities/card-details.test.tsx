// @vitest-environment jsdom
/** Optional entity reads require both visibility and an enabled card field. */
import type { ApiClient } from "@kaneo/plugin-sdk/web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { translate } from "../../../../../tests/translate.js";
import type { CardView } from "../../../../card-preferences.js";
import { useCardVisibility, usePageDetails, useTaskDetails } from "./card-details.js";
import type { EntityContext } from "./context.js";

const scope = { userId: "user", workspaceId: "workspace", projectId: "project" };
const view: CardView = { visible: {}, order: [], lines: 0 };

/** Expose the first resolved column so the test observes the follow-up detail queries. */
function Details({ context }: { context: EntityContext }) {
  const task = useTaskDetails(
    context,
    { kind: "task", id: "t", title: "Work", assigneeId: "owner", status: "queued" },
    true,
    view,
    [],
  );
  usePageDetails(context, { kind: "page", id: "p", title: "Page", authorId: "user", parentId: "root" }, true, view);
  return <div>{task.columnName}</div>;
}

it("skips directory, parent and label requests when card visibility settings omit those fields", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient();
  const api: ApiClient = {
    get: vi.fn().mockResolvedValue([{ slug: "queued", name: "Queued", projectId: "project", isFinal: false }]),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", { useT: () => translate("en-US") });
  onTestFinished(async () => {
    await act(async () => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Details context={{ scope, apis: { kaneo: api, wiki: api }, openTask: vi.fn() }} />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    expect(host.textContent).toBe("Queued");
  });
  expect(api.get).toHaveBeenCalledExactlyOnceWith("/column/project");
});

it("keeps a card hidden when the observer has no entries", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(notify: (entries: IntersectionObserverEntry[]) => void) {
        notify([]);
      }
      observe() {}
      disconnect() {}
    },
  );
  onTestFinished(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
  /** Render the actual visibility decision for the observed element. */
  function Card() {
    const { ref, visible } = useCardVisibility();
    return <div ref={ref} hidden={!visible} />;
  }
  await act(async () => root.render(<Card />));
  expect(host.firstElementChild?.hasAttribute("hidden")).toBe(true);
});
