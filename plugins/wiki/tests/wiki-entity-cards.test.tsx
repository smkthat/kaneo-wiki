// @vitest-environment jsdom
import type { ApiClient } from "@kaneo/plugin-sdk/web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type CardPreferences, defaultCardView } from "../src/card-preferences.js";
import { storageKey } from "../src/web/lib/cards/personal.js";
import { CardProvider } from "../src/web/components/cards/preferences.js";
import { LiveCard } from "../src/web/components/editor/entities/card-body.js";
import { CardPreview } from "../src/web/components/editor/entities/card-preview.js";
import { WikiEntityProvider } from "../src/web/components/editor/entities/context.js";
import type { EntityRecord } from "../src/web/components/editor/entities/data.js";
import { LinkedTaskRow } from "../src/web/components/materials/linked-task-row.js";
import { PageRelations } from "../src/web/components/materials/page-relations.js";
import { translate } from "./translate.js";

const scope = {
  userId: "reader",
  workspaceId: "workspace",
  projectId: "project",
};
const task: EntityRecord = {
  kind: "task",
  id: "t",
  key: "TEST-1",
  title: "Card",
  priority: "medium",
  status: "doing",
  due: "2026-12-11",
  descriptionDeferred: true,
  assignee: "Sam A.",
  subtasks: { completed: 0, total: 2 },
};
const custom = [
  { id: "a", name: "Sprint", type: "number" },
  { id: "b", name: "Team", type: "text" },
  { id: "c", name: "Ready", type: "boolean" },
  { id: "d", name: "Stage", type: "dropdown" },
  { id: "hidden", name: "Private", type: "text" },
];
const fields = {
  lines: 2,
  visible: {
    "custom:a": true,
    "custom:b": true,
    "custom:c": true,
    "custom:d": true,
  },
  order: ["custom:c", "custom:b", "due", "custom:a", "status", "labels", "custom:d"],
} satisfies CardPreferences;

let host: HTMLElement;
let root: Root;
let queryClient: QueryClient;
let denied: boolean;
let offline: boolean;
const open = vi.fn();
const get = vi.fn(async (path: string) => {
  switch (path) {
    case "/projects/project/card-defaults":
      return {};
    case "/custom-field/project/project":
      return custom.map((field) => ({ ...field, projectId: "project" }));
    case "/column/project":
      return [
        { projectId: "project", slug: "doing", name: "Doing", isFinal: false },
        {
          projectId: "project",
          slug: "ready",
          name: "Ready to ship",
          isFinal: true,
        },
      ];
    case "/workspace/workspace/members":
      return [{ id: "u", name: "Alex Smith", role: "member" }];
    case "/projects/project/pages/p?expectedWorkspaceId=workspace":
      return { id: "p", title: "Parent page" };
  }
  if (denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
  switch (path) {
    case "/projects/project/pages/p/related-tasks?offset=0&expectedWorkspaceId=workspace":
      return {
        items: ["t", "hidden", "deleted"].map((taskId) => ({
          taskId,
          count: 2,
          manual: false,
        })),
        nextOffset: null,
      };
    case "/task/hidden?view=board":
      throw Object.assign(new Error("Forbidden"), { status: 403 });
    case "/task/deleted?view=board":
      throw Object.assign(new Error("Missing"), { status: 404 });
    case "/task/t?view=board":
      if (offline) throw new TypeError("Private network error");
      return {
        id: "t",
        projectId: "project",
        title: "Card",
        number: 1,
        priority: "high",
        status: "doing",
        dueDate: "2026-12-11",
        descriptionDeferred: true,
        subtaskCounts: { total: 3, completed: 1 },
      };
    case "/label/task/t":
      return ["Zone", "Docs 10", "Docs 2", "Test"].map((name, i) => ({
        name,
        id: String(i),
        color: "blue",
        taskId: "t",
      }));
    case "/task/t/description?offset=0":
      return { content: "**First** chunk\n- [x] Partial" };
    case "/custom-field/task/t":
      return custom.map(({ id }, index) => ({
        taskId: "t",
        fieldId: id,
        value: ["0", "Research", "false", "Testing", "Secret"][index],
      }));
    default:
      throw new Error(`Unexpected API call: ${path}`);
  }
});
const api = { get } as unknown as ApiClient;
const context = { scope, apis: { wiki: api, kaneo: api }, openTask: open };

beforeEach(() => {
  denied = false;
  offline = false;
  get.mockClear();
  open.mockClear();
  queryClient = new QueryClient();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button", Spinner: "span" },
    useCurrentUser: () => ({ id: scope.userId }),
    useOpenTask: () => open,
    usePluginApi: () => api,
    useKaneoApi: () => api,
    useT: () => translate("en-US"),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
});
function render(...items: EntityRecord[]) {
  return renderArticle(false, ...items);
}
async function renderArticle(settings: boolean, ...items: EntityRecord[]) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CardProvider scope={scope} allowed settings={settings}>
          {items.map((item) => (
            <LiveCard
              key={item.title}
              item={item}
              context={context}
              action={(header) => (
                <button type="button" onClick={open}>
                  {header}
                </button>
              )}
            />
          ))}
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
}

async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    assertion();
  });
}
function preferences(value: Record<string, CardPreferences>) {
  const key = storageKey(scope);
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new StorageEvent("storage", { key }));
}

it("retries a failed task read without submitting the draft or revealing unavailable tasks", async () => {
  offline = true;
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CardProvider scope={scope} allowed settings={false}>
          <WikiEntityProvider scope={scope}>
            <form onSubmit={submit}>
              <PageRelations scope={scope} pageId="p" editor={null} canWrite />
            </form>
          </WikiEntityProvider>
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(host.querySelectorAll(".wiki-related-list [role=alert]")).toHaveLength(1));
  expect(host.textContent).not.toContain("Private network error");
  const retry = host.querySelector<HTMLButtonElement>(".wiki-related-list button");
  expect(retry?.textContent).toBe("Try again");
  expect(get).toHaveBeenCalledWith("/projects/project/pages/p/related-tasks?offset=0&expectedWorkspaceId=workspace");
  expect(get.mock.calls.filter(([url]) => url === "/task/t?view=board")).toHaveLength(1);
  offline = false;
  await act(async () => retry?.click());
  await until(() => expect(host.querySelector(".wiki-related-title")?.textContent).toBe("Card"));
  expect(host.querySelectorAll(".wiki-related-list li")).toHaveLength(1);
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(get.mock.calls.filter(([url]) => url === "/task/t?view=board")).toHaveLength(2);
  expect(get.mock.calls.filter(([url]) => url.includes("/related-tasks?"))).toHaveLength(1);
  expect(submit).not.toHaveBeenCalled();
});

it("shows only ID, priority, title, due date, finder and independent pin in linked rows", async () => {
  preferences({ task: fields });
  const pin = vi.fn(),
    find = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CardProvider scope={scope} allowed settings={false}>
          <ul>
            <LinkedTaskRow
              row={{ taskId: "t", manual: true, count: 2 }}
              context={context}
              canWrite
              canFind
              pending={false}
              onPin={pin}
              onFind={find}
            />
          </ul>
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(host.querySelector(".wiki-related-title")?.textContent).toBe("Card"));
  const leading = host.querySelector(".wiki-related-leading");
  expect(leading?.firstElementChild?.textContent).toBe("#1");
  expect(leading?.lastElementChild?.textContent).toBe("High priority");
  expect(host.querySelector(".wiki-related-due")?.textContent).toContain("Dec 11");
  expect(host.querySelector(".wiki-related-progress")?.textContent).toBe("2");
  for (const selector of [".wiki-related-secondary", ".wiki-related-person", ".wiki-related-extra", ".wiki-label-chip"])
    expect(host.querySelector(selector)).toBeNull();
  expect(get.mock.calls.flat()).not.toContain("/task/t/description?offset=0");
  expect(get.mock.calls.flat()).not.toContain("/label/task/t");
  expect(get.mock.calls.flat()).not.toContain("/custom-field/task/t");
  await act(async () => host.querySelector<HTMLButtonElement>(".wiki-related-title")?.click());
  expect(open).toHaveBeenCalledExactlyOnceWith("t");
  await act(async () => host.querySelector<HTMLButtonElement>(".wiki-related-progress button")?.click());
  expect(find).toHaveBeenCalledOnce();
  await act(async () => host.querySelector<HTMLButtonElement>(".wiki-related-actions button")?.click());
  expect(pin).toHaveBeenCalledOnce();
});

it("suspends optional requests while settings cover the article", async () => {
  preferences({ task: fields });
  await renderArticle(true, task);
  await until(() => expect(queryClient.isFetching()).toBe(0));
  expect(get.mock.calls.map(([url]) => url)).toEqual([
    "/projects/project/card-defaults",
    "/custom-field/project/project",
  ]);
  await render(task);
  await until(() => expect(host.querySelectorAll(".wiki-entity-more")).toHaveLength(2));
});

it("deduplicates scoped reads, keeps independent overflow actions and removes denied data", async () => {
  preferences({ task: fields });
  await render(task, { ...task, title: "Same reference" });
  await until(() => expect(host.querySelectorAll(".wiki-entity-more")).toHaveLength(4));
  for (const path of ["/label/task/t", "/custom-field/task/t", "/column/project", "/task/t/description?offset=0"]) {
    expect(get.mock.calls.filter(([url]) => url === path)).toHaveLength(1);
  }
  const card = host.querySelector(".wiki-entity-card-layout");
  const labels = card?.querySelector<HTMLButtonElement>('[aria-label="More labels (2)"]');
  const values = card?.querySelector<HTMLButtonElement>('[aria-label="More custom fields (1)"]');
  expect(card?.querySelector("button button")).toBeNull();
  expect(card?.textContent).toContain("First chunk");
  expect(card?.textContent).not.toContain("Checklist");
  expect(card?.textContent).toContain("0/2");
  expect(card?.textContent).not.toContain("Zone");
  expect(card?.textContent).not.toContain("Testing");
  expect(card?.textContent).not.toContain("Private");
  expect(card?.textContent).not.toContain("Ready");
  expect(card?.querySelector(".wiki-entity-card-id")?.textContent).toBe("Task");
  const texts = Array.from(
    card?.querySelectorAll(".wiki-entity-chip-text, .wiki-label-chip > span") ?? [],
    (el) => el.textContent,
  );
  expect(texts.slice(0, 6)).toEqual(["Research", "Dec 11", "0", "Doing", "Docs 2", "Docs 10"]);
  expect(JSON.stringify(queryClient.getQueriesData({}))).not.toContain("Secret");
  await act(async () => labels?.click());
  expect(document.querySelector(".wiki-entity-overflow")?.textContent).toContain("Zone");
  await act(async () => labels?.click());
  await act(async () => values?.click());
  expect(document.querySelector(".wiki-entity-overflow")?.textContent).toContain("Stage · Testing");
  expect(open).not.toHaveBeenCalled();
  denied = true;
  await act(async () => {
    await queryClient.invalidateQueries();
  });
  await until(() => expect(host.querySelector(".wiki-entity-more")).toBeNull());
  expect(document.querySelector(".wiki-entity-overflow")).toBeNull();
  for (const text of ["First chunk", "Research", "Zone", "Testing"]) {
    expect(host.textContent).not.toContain(text);
    expect(JSON.stringify(queryClient.getQueriesData({}))).not.toContain(text);
  }
  expect(host.textContent).toContain("Card");
});

it("waits for visibility before requesting task-specific details", async () => {
  let notify: (visible: boolean) => void = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        notify = (isIntersecting) =>
          callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      observe() {}
      disconnect() {}
    },
  );
  preferences({ task: fields });
  await render(task);
  await until(() => expect(queryClient.isFetching()).toBe(0));
  expect(get.mock.calls.flat().some((path) => path.includes("/task/"))).toBe(false);
  await act(async () => notify(true));
  await until(() => expect(host.textContent).toContain("Research"));
  await act(async () => notify(false));
  expect(host.textContent).not.toContain("Research");
});

it("clears the previous value selection immediately and skips disabled details", async () => {
  preferences({ task: fields });
  await render(task);
  await until(() => expect(host.textContent).toContain("Research"));
  await act(async () => preferences({ task: { visible: { "custom:a": true, labels: false } } }));
  expect(host.textContent).not.toContain("Research");
  await until(() => expect(host.textContent).toContain("Sprint · 0"));
  await until(() => expect(JSON.stringify(queryClient.getQueriesData({}))).not.toContain("Research"));
  expect(host.textContent).not.toContain("Docs 2");
  expect(host.textContent).not.toContain("First chunk");
});

it("collapses final columns with a visible status and expands only on request", async () => {
  preferences({
    task: { ...fields, visible: { ...fields.visible, status: false } },
  });
  await render({ ...task, status: "ready" });
  await until(() => expect(host.textContent).toContain("Ready to ship"));
  expect(host.textContent).toContain("TEST-1");
  expect(host.textContent).toContain("Sam A.");
  expect(host.querySelector(".wiki-entity-priority")).toBeNull();
  expect(get.mock.calls.flat().some((path) => path.includes("/task/"))).toBe(false);
  await act(async () =>
    preferences({
      task: {
        ...fields,
        visible: { ...fields.visible, status: false, done: true },
      },
    }),
  );
  await until(() => expect(host.textContent).toContain("Research"));
  expect(host.querySelector("[data-priority-style=marks]")).not.toBeNull();
});

it("hides private and absent attributes, preserves project zeroes and resolves permitted page data", async () => {
  const page: EntityRecord = {
    kind: "page",
    id: "child",
    title: "Page",
    parentId: "p",
    authorId: "u",
    revision: 4,
    excerpt: "Text",
  };
  const user: EntityRecord = {
    kind: "user",
    id: "u",
    title: "Alex Smith",
    image: "//external.invalid/img",
    email: "a@example.com",
  };
  await render(page, user, {
    kind: "project",
    id: "new",
    title: "Archived",
    status: "archived",
    taskCount: 0,
    completion: 0,
  });
  await until(() => expect(host.textContent).toContain("0 tasks"));
  expect(host.textContent).toContain("0% complete");
  expect(host.textContent).not.toContain("a@example.com");
  expect(host.querySelector("img")).toBeNull();
  expect(host.textContent).toContain("AS");
  expect(get.mock.calls.flat()).toEqual(["/projects/project/card-defaults"]);
  await act(async () =>
    preferences({
      page: {
        lines: 2,
        visible: { author: true, parent: true, revision: true },
      },
      user: { visible: { email: true } },
    }),
  );
  await until(() => expect(host.textContent).toContain("Revision author · Alex Smith"));
  expect(host.textContent).toContain("Parent page");
  expect(host.textContent).toContain("a@example.com");
  expect(host.textContent).toContain("Revision 4");
  expect(host.textContent).toContain("Text");
});

it("uses the same compact renderer in the preview without task reads", async () => {
  localStorage.setItem("user-preferences", JSON.stringify({ state: { priorityIconStyle: "classic" } }));
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CardProvider scope={scope} allowed settings={false}>
          <CardPreview kind="task" view={{ ...defaultCardView("task", []), lines: 3 }} completed={false} />
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
  expect(host.querySelector(".wiki-entity-preview [data-priority-style=classic]")).not.toBeNull();
  expect(host.querySelector(".wiki-entity-card-link")).toBeNull();
  expect(host.querySelector(".wiki-entity-card-excerpt")?.textContent).toBe(
    translate("en-US")("entityExampleTaskText"),
  );
  expect(host.textContent).toContain("3/7");
  expect(get.mock.calls.flat()).toEqual(["/projects/project/card-defaults"]);
});

it("keeps meaningful fields despite hidden card preferences and omits unavailable actions", async () => {
  preferences({
    task: {
      visible: {
        number: false,
        priority: false,
        due: false,
        labels: true,
        person: true,
      },
      lines: 3,
    },
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CardProvider scope={scope} allowed settings={false}>
          <ul>
            <LinkedTaskRow
              row={{ taskId: "t", manual: true, count: 0 }}
              context={context}
              canWrite={false}
              canFind
              pending={false}
              onPin={vi.fn()}
              onFind={vi.fn()}
            />
          </ul>
        </CardProvider>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(host.querySelector(".wiki-related-leading")?.textContent).toContain("#1"));
  expect(host.querySelector(".wiki-related-leading")?.textContent).toContain("High");
  expect(host.querySelector(".wiki-related-due")?.textContent).toContain("Dec 11");
  expect(host.querySelector(".wiki-related-actions")).toBeNull();
  expect(host.querySelector(".wiki-related-progress")).toBeNull();
  expect(host.querySelector(".wiki-related-secondary")).toBeNull();
});
