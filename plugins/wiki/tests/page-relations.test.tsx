// @vitest-environment jsdom
/** Verify readable task selection, single writes and recovery in the page panel. */
import type { PluginTask, QueryState } from "@kaneo/plugin-sdk/web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import type { RelatedTask } from "../src/domain/task-occurrences.js";
import { WikiEntityProvider } from "../src/web/components/editor/entities/context.js";
import { PageDocuments } from "../src/web/components/materials/page-documents.js";
import { PageRelations } from "../src/web/components/materials/page-relations.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { deferred, until } from "./page-materials-fixture.js";
import { translate } from "./translate.js";

const scope = { userId: "member", workspaceId: "workspace-1", projectId: "project-1" };
const relatedPath = "/projects/project-1/pages/page-1/related-tasks?offset=0&expectedWorkspaceId=workspace-1";
const readablePath = "/projects/project-1/pages/page-1/readable-task-ids?expectedWorkspaceId=workspace-1";
const pinPath = "/projects/project-1/tasks/task-active/pages/page-1?expectedWorkspaceId=workspace-1";

/** Give each candidate a host task record scoped to its project. */
function task(id: string, title: string, projectId = scope.projectId): PluginTask {
  return {
    id,
    title,
    projectId,
    status: "doing",
    number: null,
    description: null,
    priority: null,
    assigneeId: null,
    assigneeName: null,
    startDate: null,
    dueDate: null,
  };
}

const active = {
  ...task("task-active", "Active task"),
  dueDate: "2026-04-05T17:00:00Z",
  dueDateTimeZone: "Asia/Bangkok",
};
const alternate = task("task-alternate", "Alternate task");
const privateTask = task("task-private", "Private task");
const foreign = task("task-foreign", "Task from another project", "project-2");

/** Mount real PageRelations and its entity provider against a synthetic host and transport. */
function fixture() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  let taskState: QueryState<PluginTask[]> = { data: [], isLoading: false, error: null };
  let rows: RelatedTask[] = [];
  const get = vi.fn(async (path: string) => {
    if (path === relatedPath) return { items: rows, nextOffset: null };
    if (path === "/projects/project-1/pages/page-1/documents?expectedWorkspaceId=workspace-1") return [];
    if (path === "/task/task-active?view=board") return active;
    if (path === "/column/project") return [];
    throw new Error(`Unexpected GET ${path}`);
  });
  const post = vi.fn(async (_path: string, _body: unknown): Promise<string[]> => []);
  const put = vi.fn(async (_path: string, _body?: unknown): Promise<void> => {});
  const remove = vi.fn(async (_path: string): Promise<void> => {});
  const useTasks = vi.fn((_projectId: string) => taskState);
  const api = { get, post, put, delete: remove };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button", Spinner: "span" },
    useCurrentUser: () => ({ id: scope.userId }),
    useOpenTask: () => vi.fn(),
    usePluginApi: () => api,
    useKaneoApi: () => api,
    useT: () => translate("en-US"),
    useTasks,
  });
  onTestFinished(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  });

  const refresh = () => act(async () => client.invalidateQueries({ queryKey: wikiKey(scope) }));
  const render = (canWrite = true, panel: "tasks" | "documents" = "tasks") =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiEntityProvider scope={scope}>
            {panel === "tasks" ? (
              <PageRelations scope={scope} pageId="page-1" editor={null} canWrite={canWrite} />
            ) : (
              <PageDocuments scope={scope} pageId="page-1" canWrite={canWrite} />
            )}
          </WikiEntityProvider>
        </QueryClientProvider>,
      ),
    );
  const picker = () => host.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Link a task"]')!;
  const link = () => host.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!;
  const add = () => host.querySelector<HTMLButtonElement>('button[aria-label="Link a task"][aria-expanded]')!;
  const cancel = () => host.querySelector<HTMLButtonElement>('button[aria-label="Cancel"]')!;
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
  /** Fail explicitly if a readable choice is missing from the open list. */
  function option(title: string) {
    const item = options().find((element) => element.textContent === title);
    if (!item) throw new Error(`Missing option: ${title}`);
    return item;
  }
  const setRows = (value: RelatedTask[]) => {
    rows = value;
  };
  const setTasks = (data?: PluginTask[], isLoading = false, error: Error | null = null) => {
    taskState = { data, isLoading, error };
  };
  return {
    host,
    invalidate,
    get,
    post,
    put,
    remove,
    useTasks,
    refresh,
    render,
    picker,
    link,
    add,
    cancel,
    options,
    option,
    setRows,
    setTasks,
  };
}

/** Dispatch a navigation key to the focused control in the actual combobox. */
function key(target: Element, value: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
}

it("shows the selected due day on linked tasks in the reader panel", async () => {
  const view = fixture();
  view.setRows([{ taskId: active.id, count: 0, manual: true }]);
  await view.render(false);
  await until(() => expect(view.host.textContent).toContain("Due Apr 6, 2026"));
});

it("keeps the picker unavailable through task load, empty results and query failure, then recovers on reopening", async () => {
  const view = fixture();
  const firstRead = deferred<{ items: RelatedTask[]; nextOffset: null }>();
  view.get.mockImplementationOnce(() => firstRead.promise);
  view.setTasks(undefined, true);
  await view.render();
  expect(view.host.querySelector('[role="status"]')?.textContent).toBe("Loading…");
  expect(view.add().disabled).toBe(true);

  await act(async () => firstRead.reject(new Error("Fixture list failed")));
  await until(() =>
    expect(view.host.querySelector('[role="alert"]')?.textContent).toBe("Wiki could not load this information."),
  );
  expect(view.get).toHaveBeenCalledExactlyOnceWith(relatedPath);
  const retry = Array.from(view.host.querySelectorAll("button")).find((button) => button.textContent === "Try again")!;
  await act(async () => retry.click());
  await until(() => expect(view.add().disabled).toBe(false));
  expect(view.host.textContent).toContain("No linked tasks.");
  expect(view.get.mock.calls).toEqual([[relatedPath], [relatedPath]]);
  await act(async () => view.add().click());
  expect(view.picker().disabled).toBe(true);
  expect(view.link().disabled).toBe(true);
  expect(view.useTasks).toHaveBeenCalledWith(scope.projectId);
  expect(view.post).not.toHaveBeenCalled();

  view.setTasks([]);
  await view.render();
  await until(() => expect(view.picker().disabled).toBe(true));
  expect(view.post).not.toHaveBeenCalled();
  expect(view.host.querySelector('[role="alert"]')).toBeNull();

  view.setTasks([active], false, new Error("Fixture host failed"));
  await view.render();
  expect(view.host.querySelector('[role="alert"]')?.textContent).toBe("Could not load tasks for this project.");
  expect(view.post).not.toHaveBeenCalled();

  view.post.mockRejectedValueOnce(new Error("Fixture access read failed")).mockResolvedValueOnce([active.id]);
  view.setTasks([active]);
  await view.render();
  await until(() => {
    expect(view.post).toHaveBeenCalledTimes(1);
    expect(view.host.querySelector('[role="alert"]')?.textContent).toBe("Could not load tasks for this project.");
  });
  expect(view.picker().disabled).toBe(true);
  await act(async () => view.cancel().click());
  await until(() => expect(document.activeElement).toBe(view.add()));
  await act(async () => view.add().click());
  await until(() => expect(view.picker().disabled).toBe(false));
  expect(view.post.mock.calls).toEqual([
    [readablePath, { ids: [active.id] }],
    [readablePath, { ids: [active.id] }],
  ]);
  expect(view.host.querySelector('[role="alert"]')).toBeNull();
  expect(view.put).not.toHaveBeenCalled();
});

it("blocks a stale choice when task or page permissions change while leaving eligible tasks selectable", async () => {
  const view = fixture();
  view.setTasks([active, alternate, privateTask, foreign]);
  const allowed = deferred<string[]>();
  view.post.mockReturnValueOnce(allowed.promise).mockResolvedValue([alternate.id]);
  await view.render();
  await until(() => expect(view.add().disabled).toBe(false));
  await act(async () => {
    view.add().focus();
    view.add().click();
  });
  expect(view.picker().disabled).toBe(true);
  await act(async () => allowed.resolve([active.id, alternate.id]));
  await until(() => expect(view.picker().disabled).toBe(false));
  expect(document.activeElement).toBe(view.picker());
  await act(async () => {
    view.picker().focus();
    key(view.picker(), "ArrowDown");
  });
  await until(() => expect(view.options()).toHaveLength(2));
  expect(view.options().map((option) => option.textContent)).toEqual([active.title, alternate.title]);
  await act(async () => key(view.option(active.title), "Enter"));
  expect(view.link().disabled).toBe(false);
  expect(document.activeElement).toBe(view.picker());
  expect(view.post).toHaveBeenCalledExactlyOnceWith(readablePath, { ids: [active.id, alternate.id, privateTask.id] });

  await view.refresh();
  await until(() => expect(view.link().disabled).toBe(true));
  await act(async () => view.link().click());
  expect(view.put).not.toHaveBeenCalled();
  expect(view.picker().disabled).toBe(false);
  await act(async () => view.picker().click());
  expect(view.options().map((option) => option.textContent)).toEqual([alternate.title]);
  await act(async () => view.option(alternate.title).click());
  expect(view.link().disabled).toBe(false);

  await view.render(false);
  expect(view.host.querySelector('button[aria-label="Link a task"]')).toBeNull();
  expect(view.host.querySelector('button[aria-label="Link"]')).toBeNull();
  expect(view.put).not.toHaveBeenCalled();
});

/** Choose the readable task without submitting the picker. */
async function chooseTask(view: ReturnType<typeof fixture>) {
  view.setTasks([active]);
  view.post.mockResolvedValue([active.id]);
  await view.render();
  await until(() => expect(view.add().disabled).toBe(false));
  await act(async () => view.add().click());
  await until(() => expect(view.picker().disabled).toBe(false));
  await act(async () => view.picker().click());
  await act(async () => view.option(active.title).click());
}

it("sends one scoped link for a double click before pending renders and restores focus after saving", async () => {
  const view = fixture();
  const pin = deferred<void>();
  view.put.mockReturnValue(pin.promise);
  await chooseTask(view);
  await act(async () => {
    view.link().click();
    view.link().click();
    view.cancel().click();
  });
  expect(view.put).toHaveBeenCalledExactlyOnceWith(pinPath, undefined);
  expect(view.invalidate).not.toHaveBeenCalled();
  await until(() => {
    expect(view.link().disabled).toBe(true);
    expect(view.picker().disabled).toBe(true);
    expect(view.cancel().disabled).toBe(true);
  });
  await act(async () => view.link().click());
  expect(view.put).toHaveBeenCalledExactlyOnceWith(pinPath, undefined);
  expect(view.host.textContent).toContain("No linked tasks.");

  view.setRows([{ taskId: active.id, count: 0, manual: true }]);
  await act(async () => pin.resolve());
  await until(() => {
    expect(view.host.querySelector('button[aria-label="Unlink Active task"]')).not.toBeNull();
    expect(view.host.querySelector('button[aria-label="Link"]')).toBeNull();
    expect(document.activeElement).toBe(view.add());
  });
  expect(view.get.mock.calls.filter(([path]) => path === relatedPath)).toEqual([[relatedPath], [relatedPath]]);
  expect(view.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: wikiKey(scope) });
  const preReopenCalls = view.post.mock.calls.length;
  await act(async () => view.add().click());
  await until(() => expect(view.picker().disabled).toBe(true));
  expect(view.post).toHaveBeenCalledTimes(preReopenCalls);
});

it("keeps focus in another input while the saved task list refreshes", async () => {
  const view = fixture();
  const refresh = deferred<{ items: RelatedTask[]; nextOffset: null }>();
  await chooseTask(view);
  view.get.mockReturnValueOnce(refresh.promise);
  await act(async () => view.link().click());
  await until(() => expect(view.picker()).toBeNull());
  expect(view.add().disabled).toBe(true);
  const search = document.createElement("input");
  view.host.append(search);
  search.focus();
  await act(async () => refresh.resolve({ items: [{ taskId: active.id, manual: true, count: 0 }], nextOffset: null }));
  await until(() => expect(view.add().disabled).toBe(false));
  expect(document.activeElement).toBe(search);
});

it("keeps the failed task choice until one explicit retry succeeds", async () => {
  const view = fixture();
  view.put.mockRejectedValueOnce(new Error("Fixture link failed"));
  await chooseTask(view);
  await act(async () => view.link().click());
  await until(() => expect(view.host.querySelector('[role="alert"]')).not.toBeNull());
  expect(view.put).toHaveBeenCalledExactlyOnceWith(pinPath, undefined);
  expect(view.invalidate).not.toHaveBeenCalled();
  view.setRows([{ taskId: active.id, count: 0, manual: true }]);
  await act(async () => view.link().click());
  await until(() => expect(view.host.querySelector('button[aria-label="Unlink Active task"]')).not.toBeNull());
  expect(view.host.querySelector('[role="alert"]')).toBeNull();
  expect(view.put.mock.calls).toEqual([
    [pinPath, undefined],
    [pinPath, undefined],
  ]);
  expect(view.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: wikiKey(scope) });
});

it("retains a pending task link across remount without blocking documents and allows retry after failure", async () => {
  const view = fixture();
  const pin = deferred<void>();
  view.put.mockReturnValueOnce(pin.promise);
  await chooseTask(view);
  await act(async () => view.link().click());
  expect(view.put).toHaveBeenCalledExactlyOnceWith(pinPath, undefined);
  await view.render(true, "documents");
  await until(() =>
    expect(view.host.querySelector<HTMLButtonElement>('button[aria-label="Link a document"]')?.disabled).toBe(false),
  );
  await view.render();
  await until(() => expect(view.host.textContent).toContain("No linked tasks."));
  await act(async () => view.add().click());
  expect(view.picker()).toBeNull();
  expect(view.add().disabled).toBe(true);

  await act(async () => pin.reject(new Error("Fixture link failed")));
  await until(() => expect(view.add().disabled).toBe(false));
  expect(view.invalidate).not.toHaveBeenCalled();
  await chooseTask(view);
  view.setRows([{ taskId: active.id, count: 0, manual: true }]);
  await act(async () => view.link().click());
  await until(() => expect(view.host.querySelector('button[aria-label="Unlink Active task"]')).not.toBeNull());
  expect(view.put).toHaveBeenCalledTimes(2);
  expect(view.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: wikiKey(scope) });
});

it("cancels a failed choice without another write", async () => {
  const view = fixture();
  view.put.mockRejectedValueOnce(new Error("Fixture link failed"));
  await chooseTask(view);
  await act(async () => view.link().click());
  await until(() => expect(view.host.querySelector('[role="alert"]')).not.toBeNull());
  expect(view.put).toHaveBeenCalledExactlyOnceWith(pinPath, undefined);
  expect(view.link().disabled).toBe(false);
  await act(async () => view.cancel().click());
  await until(() => expect(document.activeElement).toBe(view.add()));
  expect(view.host.querySelector('[role="alert"]')).toBeNull();
  expect(view.put).toHaveBeenCalledTimes(1);
  expect(view.invalidate).not.toHaveBeenCalled();
});

it("keeps a failed unlink visible and refreshes the list after retrying it", async () => {
  const view = fixture();
  view.setRows([{ taskId: active.id, count: 0, manual: true }]);
  view.remove.mockRejectedValueOnce(new Error("Fixture unlink failed"));
  await view.render();
  const unlink = () => view.host.querySelector<HTMLButtonElement>('button[aria-label="Unlink Active task"]')!;
  await until(() => expect(unlink()).not.toBeNull());
  await act(async () => unlink().click());
  await until(() =>
    expect(view.host.querySelector('[role="alert"]')?.textContent).toBe("Wiki could not complete this action."),
  );
  expect(unlink().disabled).toBe(false);
  expect(view.get.mock.calls.filter(([path]) => path === relatedPath)).toEqual([[relatedPath]]);
  view.setRows([]);
  await act(async () => unlink().click());
  await until(() => {
    expect(view.host.textContent).toContain("No linked tasks.");
    expect(view.host.querySelector('[role="alert"]')).toBeNull();
  });
  expect(view.remove.mock.calls).toEqual([[pinPath], [pinPath]]);
  expect(view.get.mock.calls.filter(([path]) => path === relatedPath)).toEqual([[relatedPath], [relatedPath]]);
});
