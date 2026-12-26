// @vitest-environment jsdom
/** Cover localized entity search, insertion and display in the mounted editor. */
import { stubDomMethods } from "./stub-dom-methods.js";
import type { ButtonProps, InputProps } from "@kaneo/plugin-sdk/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { act, createContext, useContext, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createEntityEditorExtensions,
  WikiEntityPicker,
  WikiEntityProvider,
  WikiEntityTrigger,
} from "../src/web/components/editor/entities/index.js";
import { entityNames } from "../src/shared/document/entities/schema.js";
import { translate } from "./translate.js";

const pageSearch = vi.fn<(path: string) => void>();
const scope = {
  userId: "viewer",
  workspaceId: "workspace-1",
  projectId: "project-1",
};
const task = {
  id: "task-1",
  title: "Machine rollout",
  projectId: scope.projectId,
  number: 12,
  status: "in-progress",
  priority: "high",
  dueDate: "2026-04-05T17:00:00Z",
  dueDateTimeZone: "Asia/Bangkok",
  assigneeName: "Pilot operator",
};
const project = {
  id: "project-2",
  workspaceId: scope.workspaceId,
  name: "Reader project",
  slug: "READ",
  statistics: { totalTasks: 5, completionPercentage: 40 },
};
const page = { id: "page-1", title: "Runbook" };
const user = { id: "user-1", name: "Reviewer", role: "member,QA_Lead" };
const content = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        {
          type: entityNames.mention,
          attrs: { kind: "project", id: project.id },
        },
        {
          type: "text",
          text: "My page label",
          marks: [{ type: entityNames.link, attrs: { kind: "page", id: page.id } }],
        },
      ],
    },
    { type: entityNames.card, attrs: { kind: "task", id: task.id } },
    {
      type: "paragraph",
      content: [
        { type: entityNames.inline, attrs: { kind: "user", id: user.id } },
        {
          type: entityNames.inline,
          attrs: { kind: "task", id: "foreign-task" },
        },
      ],
    },
  ],
};

const openTask = vi.fn();
const confirmNavigate = vi.fn((action: () => void) => {
  action();
  return true;
});
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let queryClient: QueryClient;
let editor: Editor | null;
let allowed: boolean;

const ui = {
  Label: "label",
  Button: ({ size: _size, variant: _variant, ...props }: ButtonProps) => <button {...props} />,
  Input: (props: InputProps) => <input {...props} />,
};

const extensions = [StarterKit, ...createEntityEditorExtensions()];
const Locale = createContext<Parameters<typeof translate>[0]>("en-US");

function Fixture({ editable, value }: { editable: boolean; value: JSONContent | string }) {
  const current = useEditor({
    extensions,
    content: value,
    editable,
    immediatelyRender: false,
  });
  useEffect(() => {
    editor = current;
  }, [current]);
  return (
    <QueryClientProvider client={queryClient}>
      <WikiEntityProvider scope={scope} confirmNavigate={confirmNavigate}>
        {editable && current && <WikiEntityTrigger editor={current} />}
        <EditorContent editor={current} />
        {editable && current && <WikiEntityPicker editor={current} />}
      </WikiEntityProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  allowed = true;
  editor = null;
  openTask.mockClear();
  confirmNavigate.mockClear();
  queryClient = new QueryClient();
  const rect = new DOMRect(8, 8, 10, 18);
  stubDomMethods(Range.prototype, {
    getClientRects: () => Object.assign([rect], { item: (i: number) => (i === 0 ? rect : null) }),
    getBoundingClientRect: () => rect,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollBy", vi.fn());
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    useT: () => translate(useContext(Locale)),
    useCurrentUser: () => ({ id: scope.userId }),
    useOpenTask: () => openTask,
    useKaneoApi: () => ({
      get: async (path: string) => {
        if (!allowed) throw new Error("Permission denied");
        if (path === "/column/project-1" || path.startsWith("/label/task/")) return [];
        if (path === "/task/task-1?view=board") return task;
        if (path === "/task/custom-task?view=board") return { ...task, id: "custom-task", status: "QA_Approval" };
        if (path === "/task/foreign-task?view=board")
          return {
            ...task,
            id: "foreign-task",
            projectId: "foreign",
            title: "Private task",
          };
        if (path.startsWith("/task/tasks/project-1"))
          return {
            data: {
              id: scope.projectId,
              workspaceId: scope.workspaceId,
              slug: "PILOT",
              columns: [{ tasks: [task] }],
              archivedTasks: [],
              plannedTasks: [],
            },
          };
        if (path.startsWith("/search?"))
          return {
            results: [
              {
                ...task,
                type: "task",
                taskNumber: 12,
                projectSlug: "PILOT",
                workspaceId: scope.workspaceId,
              },
              {
                ...task,
                type: "task",
                id: "out-of-scope",
                projectId: "foreign",
                title: "Private project task",
              },
            ],
          };
        if (path.startsWith("/project?")) return [project];
        if (path === "/workspace/workspace-1/members") return [user];
        throw new Error(`Unexpected Kaneo path ${path}`);
      },
    }),
    usePluginApi: () => ({
      get: async (path: string) => {
        if (!allowed) throw new Error("Permission denied");
        if (path === "/projects/project-1/pages/page-1?expectedWorkspaceId=workspace-1") return page;
        if (path.startsWith("/projects/project-1/pages?")) {
          pageSearch(path);
          return path.includes("q=") ? [] : [page];
        }
        throw new Error(`Unexpected Wiki path ${path}`);
      },
    }),
    ui,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  editor = null;
  vi.unstubAllGlobals();
});

function key(element: Element, value: string) {
  element.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: value,
      bubbles: true,
      cancelable: true,
    }),
  );
}

it("resolves live details in reader mode and uses guarded native task navigation", async () => {
  await act(async () => root.render(<Fixture editable={false} value={content} />));
  await vi.waitFor(() => {
    expect(host.querySelector(".wiki-entity-card-title")?.textContent).toBe(task.title);
    expect(host.querySelector('a[href$="/project/project-2"]')?.textContent).toContain(project.name);
    expect(host.querySelector('a[href$="#project=project-1&page=page-1"]')?.textContent).toBe("My page label");
    expect(host.querySelector('[aria-label="Change reference display"]')).toBeNull();
    expect(host.textContent).toContain("Unavailable task");
  });
  expect(host.textContent).not.toContain("Private task");
  const taskAction = host.querySelector<HTMLButtonElement>(".wiki-entity-card-link");
  expect(taskAction?.textContent).toContain(task.title);
  const details = taskAction?.nextElementSibling;
  expect(details?.textContent).toContain("In progress");
  expect(details?.textContent).toContain("High priority");
  expect(details?.textContent).toContain("Due Apr 6, 2026");
  await act(async () => taskAction?.click());
  expect(confirmNavigate).toHaveBeenCalledOnce();
  expect(openTask).toHaveBeenCalledExactlyOnceWith(task.id);
  await act(async () => host.querySelector<HTMLButtonElement>("button.wiki-entity-inline-link")?.click());
  expect(document.querySelector(".wiki-entity-profile")?.textContent).toContain(user.name);
  expect(document.querySelector(".wiki-entity-profile a")?.getAttribute("href")).toBe(
    "/dashboard/workspace/workspace-1/members",
  );
});

it("hides previously resolved names when the current viewer loses access", async () => {
  await act(async () => root.render(<Fixture editable={false} value={content} />));
  await vi.waitFor(() => expect(host.textContent).toContain(task.title));
  allowed = false;
  await act(async () => queryClient.invalidateQueries());
  await vi.waitFor(() => {
    expect(host.textContent).toContain("Unavailable project");
    expect(host.textContent).not.toContain(task.title);
    expect(host.textContent).not.toContain(project.name);
    expect(host.textContent).not.toContain(user.name);
  });
  expect(host.textContent).toContain("My page label");
  expect(host.querySelector(".wiki-entity-card-link")).toBeNull();
});

it("updates node views, marks and the picker without changing author content on a language switch", async () => {
  const render = (locale: Parameters<typeof translate>[0]) =>
    root.render(
      <Locale.Provider value={locale}>
        <Fixture editable value={content} />
      </Locale.Provider>,
    );
  await act(async () => render("en-US"));
  await vi.waitFor(() => {
    expect(host.textContent).toContain("High priority");
    expect(host.textContent).toContain("Unavailable task");
    expect(host.textContent).toContain("Open Runbook");
  });
  if (!editor) throw new Error("Editor was not mounted");
  const before = editor.getJSON();
  const ru = translate("ru-RU");
  await act(async () => render("ru-RU"));
  expect(host.textContent).toContain(ru("entityInProgress"));
  expect(host.textContent).toContain(ru("entityHighPriority"));
  expect(host.textContent).toContain(
    new Intl.DateTimeFormat("ru-RU", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date("2026-04-06")),
  );
  expect(host.textContent).toContain(ru("entityAssigned", { name: task.assigneeName }));
  expect(host.textContent).toContain(ru("entityUnavailableTask"));
  expect(host.textContent).toContain(ru("entityOpen", { title: page.title }));
  expect(host.textContent).toContain("My page label");
  expect(host.querySelector(".wiki-entity-display-trigger")?.getAttribute("title")).toBe(ru("entityChangeDisplay"));
  await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${ru("entityInsert")}"]`)?.click());
  expect(document.querySelector('[role="combobox"]')?.getAttribute("placeholder")).toBe(ru("entitySearchPlaceholder"));
  for (const [label, option] of [
    [ru("entityReferenceKind"), ru("entityUser")],
    [ru("entityReferenceDisplay"), ru("entityCard")],
  ]) {
    const trigger = document.querySelector<HTMLButtonElement>(
      `.wiki-entity-picker button[role="combobox"][aria-label="${label}"]`,
    );
    if (!trigger) throw new Error(`Missing reference filter: ${label}`);
    await act(async () => trigger.click());
    const choice = [...document.querySelectorAll<HTMLElement>('.wiki-panel-select-list [role="option"]')].find(
      (item) => item.textContent === option,
    );
    if (!choice) throw new Error(`Missing reference choice: ${option}`);
    await act(async () => choice.click());
    expect(trigger.textContent).toBe(option);
    expect(trigger.isConnected).toBe(true);
  }
  await vi.waitFor(() => {
    const matches = document.querySelectorAll(".wiki-entity-option");
    expect(matches).toHaveLength(1);
    expect(matches[0]?.textContent).toContain(user.name);
  });
  expect(editor.getJSON()).toEqual(before);
});

it("localizes built-in roles and project counts and leaves custom roles and statuses intact", async () => {
  const ru = translate("ru-RU");
  const value = {
    type: "doc",
    content: [
      { type: entityNames.card, attrs: { kind: "task", id: "custom-task" } },
      { type: entityNames.card, attrs: { kind: "user", id: user.id } },
      { type: entityNames.card, attrs: { kind: "project", id: project.id } },
    ],
  };
  await act(async () =>
    root.render(
      <Locale.Provider value="ru-RU">
        <Fixture editable={false} value={value} />
      </Locale.Provider>,
    ),
  );
  await vi.waitFor(() => {
    expect(host.textContent).toContain(project.name);
    expect(host.textContent).toContain(user.name);
    expect(host.textContent).toContain("QA_Approval");
  });
  expect(host.textContent).toContain(ru("entityTasks", { count: 5 }));
  expect(host.textContent).toContain(ru("entityCompletion", { percent: 40 }));
  expect(host.textContent).toContain(`${ru("entityMember")}, QA_Lead`);
});

it("inserts a mention with the editor keyboard and uses only the reference ID", async () => {
  pageSearch.mockClear();
  await act(async () => root.render(<Fixture editable value="<p>See</p>" />));
  if (!editor) throw new Error("Editor was not mounted");
  const current = editor;
  const surface = current.view.dom;
  await act(async () => {
    current.view.focus();
    current.commands.setTextSelection(4);
    current.commands.insertContent(" @machine");
  });
  await vi.waitFor(() => expect(document.querySelector('[role="option"]')?.textContent).toContain(task.title));
  await vi.waitFor(() => {
    const queries = pageSearch.mock.calls.map(([path]) => new URL(path, "https://example.test").searchParams);
    expect(queries.some((q) => q.get("q") === "machine" && q.get("expectedWorkspaceId") === scope.workspaceId)).toBe(
      true,
    );
  });
  expect(document.activeElement).toBe(surface);
  expect(surface.getAttribute("aria-activedescendant")).not.toBeNull();
  expect(document.querySelector(".wiki-entity-picker")?.textContent).not.toContain("Private project task");
  await act(async () => key(surface, "Enter"));
  expect(current.getJSON().content?.[0]?.content).toEqual([
    { type: "text", text: "See " },
    { type: entityNames.mention, attrs: { kind: "task", id: task.id } },
    { type: "text", text: " " },
  ]);
  expect(document.querySelector(".wiki-entity-picker")).toBeNull();
});

it("preserves the selected author text when picking a reference from the toolbar", async () => {
  await act(async () => root.render(<Fixture editable value="<p>Chosen text</p>" />));
  if (!editor) throw new Error("Editor was not mounted");
  const current = editor;
  await act(async () => {
    current.commands.setTextSelection({ from: 1, to: 7 });
    host.querySelector<HTMLButtonElement>('[aria-label="Insert reference"]')?.click();
  });
  await vi.waitFor(() => expect(document.querySelector('[role="option"]')?.textContent).toContain(page.title));
  const input = document.querySelector('[aria-label="Search references"]');
  expect(input).not.toBeNull();
  if (!input) return;
  await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]')).toHaveLength(4));
  await act(async () => key(input, "ArrowDown"));
  await act(async () => key(input, "Enter"));
  expect(current.getText()).toBe("Chosen text");
  expect(current.getJSON().content?.[0]?.content?.[0]).toEqual({
    type: "text",
    text: "Chosen",
    marks: [{ type: entityNames.link, attrs: { kind: "task", id: task.id } }],
  });
});

it("changes the display of an existing text link through its menu", async () => {
  await act(async () => root.render(<Fixture editable value={content} />));
  await vi.waitFor(() => expect(host.querySelector(".wiki-entity-mark-text")?.textContent).toBe("My page label"));
  await act(async () =>
    host.querySelector<HTMLButtonElement>(".wiki-entity-mark .wiki-entity-display-trigger")?.click(),
  );
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === "Block card",
  );
  expect(item).not.toBeUndefined();
  await act(async () => item?.click());
  if (!editor) throw new Error("Editor was not mounted");
  expect(editor.getJSON().content).toContainEqual({
    type: entityNames.card,
    attrs: { kind: "page", id: page.id },
  });
  await vi.waitFor(() => expect(host.querySelector(".wiki-entity-card-title")?.textContent).toBe(page.title));
  expect(host.querySelector(".wiki-entity-mark")).toBeNull();
});
