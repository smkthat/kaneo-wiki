// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { storageKey } from "../src/web/lib/cards/personal.js";
import { CardProvider, useCardPreferences } from "../src/web/components/cards/preferences.js";

const scope = {
  workspaceId: "workspace",
  projectId: "project",
  userId: "reader",
};
const get = vi.fn();
const put = vi.fn();
const definitions = vi.fn();
let model: ReturnType<typeof useCardPreferences>;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;
function Inspect() {
  const preferences = useCardPreferences();
  useEffect(() => {
    model = preferences;
  }, [preferences]);
  return null;
}
async function render(projectId = scope.projectId, settings = false) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CardProvider key={projectId} scope={{ ...scope, projectId }} allowed settings={settings}>
          <Inspect />
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
  await settle();
}
async function settle() {
  await act(async () => {
    await vi.waitFor(() => expect(client.isFetching()).toBe(0), {
      interval: 5,
    });
    // React Query queues observer notifications after a request settles.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    usePluginApi: () => ({ get, put }),
    useKaneoApi: () => ({ get: definitions }),
  });
  client = new QueryClient();
  root = createRoot(document.createElement("div"));
  get.mockResolvedValue({
    task: { version: 2, preferences: { lines: 2, visible: { labels: false } } },
  });
  definitions.mockResolvedValue([
    { id: "a", projectId: scope.projectId, type: "number", name: "Points" },
    { id: "x", projectId: "other", name: "Foreign", type: "text" },
  ]);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("applies scoped storage updates and falls back in memory across remounts", async () => {
  await render();
  expect(model.views.task.lines).toBe(2);
  expect(definitions).not.toHaveBeenCalled();
  const key = storageKey(scope);
  localStorage.setItem(key, JSON.stringify({ task: { lines: 3 } }));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(model.views.task.lines).toBe(3);
  expect(model.views.task.visible.labels).toBe(false);
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  await act(async () => model.change("task", "lines", 0));
  expect(model.persistent).toBe(false);
  await render("other");
  expect(model.views.task.lines).toBe(2);
  await render();
  expect(model.views.task.lines).toBe(0);
  blocked.mockRestore();
  await act(async () => model.reset("task"));
  expect(model.persistent).toBe(true);
  expect(model.views.task.lines).toBe(2);
});
it("writes only presentation keys and resets to an empty versioned default", async () => {
  await render(scope.projectId, true);
  expect(model.custom.map((f) => f.id)).toEqual(["a"]);
  put.mockResolvedValue({ version: 3, preferences: {} });
  get.mockResolvedValue({ task: { version: 3, preferences: {} } });
  await act(async () =>
    model.save(
      "task",
      {
        ...model.defaults.task,
        lines: 0,
        visible: { ...model.defaults.task.visible, labels: true },
      },
      2,
    ),
  );
  expect(put).toHaveBeenCalledWith("/projects/project/card-defaults/task?expectedWorkspaceId=workspace", {
    version: 2,
    preferences: {},
  });
  await settle();
  expect(model.versions.task).toBe(3);
  expect(model.views.task.lines).toBe(0);
});
it("clears field names and project defaults after access is revoked", async () => {
  await render(scope.projectId, true);
  const denied = Object.assign(new Error("Forbidden"), { status: 403 });
  definitions.mockRejectedValue(denied);
  get.mockRejectedValue(denied);
  await act(async () => {
    await expect(model.reload()).rejects.toThrow();
  });
  await settle();
  expect(model.custom).toEqual([]);
  expect(model.customError).toBe(true);
  expect(model.error).toBe(true);
  for (const query of client.getQueryCache().getAll()) expect(query.state.data).toBeNull();
  await expect(model.save("task", model.views.task, 2)).rejects.toThrow();
  expect(put).not.toHaveBeenCalled();
});
it("refreshes project defaults on focus even while both windows stay visible", async () => {
  await render();
  get.mockResolvedValue({ task: { version: 5, preferences: { lines: 3 } } });
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
  expect(model.versions.task).toBe(5);
  expect(model.views.task.lines).toBe(3);
});
