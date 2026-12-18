// @vitest-environment jsdom
import { WikiReaderLayoutContext } from "../src/web/wiki-layout.js";
import { WikiLocation } from "../src/web/navigation.js";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { WikiPage } from "../src/contracts.js";
import { WikiEntityProvider } from "../src/web/editor/entities/context.js";
import { LivePageForm } from "../src/web/live/live-page-form.js";
import { encode } from "../src/web/live/session.js";
import { useAssetDownload } from "../src/web/page-assets.js";
import { hasDraft, PageForm } from "../src/web/page-form.js";
import { PageHistory } from "../src/web/page-history.js";
import { translations } from "../src/web/translations.js";
import { wikiKey } from "../src/web/wiki-data.js";
import { WikiDocument } from "../src/web/wiki-document.js";
import { translate } from "./translate.js";

let locale: keyof typeof translations = "en-US";
const scope = { workspaceId: "w", projectId: "p", userId: "u" };
const key = [...wikiKey(scope), "page", "one"];
const initial: WikiPage = {
  id: "one",
  revision: 2,
  title: "Title",
  content: "Initial",
  position: 0,
  parentId: null,
  authorId: "u",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
};
const file = { id: "f", filename: "note.txt", size: 2, mimeType: "text/plain" };
const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
const inlineFilePath = "/api/plugins/wiki/projects/p/pages/one/assets/f/download";
const inlineFileMarkdown = `[note.txt](${inlineFilePath})`;
let page: WikiPage;
let files: (typeof file)[];
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;
let legacy = false;
let editedSource = "Draft";
let canRestore = true;
let authorImage: string | null = null;

vi.mock("@kaneo/plugin-sdk/ui", () => ({
  Badge: "span",
  Button: ({
    size,
    variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    size?: string;
    variant?: string;
  }) => <button {...props} />,
  Input: "input",
  Label: "label",
  Spinner: () => null,
  Separator: "hr",
  Skeleton: "div",
}));
vi.mock("@kaneo/plugin-sdk/web", () => ({
  useCurrentUser: () => ({ id: "u" }),
  useKaneoApi: () => ({
    get: async (path: string) =>
      path.startsWith("/task/")
        ? {
            id: "task",
            projectId: "p",
            title: "Check changes",
            status: "to-do",
          }
        : [{ id: "u", name: "Robin", image: authorImage }],
  }),
  useTasks: () => ({
    data: [{ id: "task", title: "Check changes", projectId: "p" }],
  }),
  useOpenTask: () => vi.fn(),
  usePluginApi: () => api,
  isPluginApiError: (error?: Error) => error instanceof Error && "status" in error,
  useT: () => translate(locale),
}));
vi.mock("../src/web/editor/wiki-editor.js", () => ({
  WikiEditor: ({
    value,
    onChange,
    onAssetClick,
  }: {
    value: string;
    onChange?: (value: string) => void;
    onAssetClick?: (path: string) => void;
  }) => (
    <>
      <button type="button" onClick={() => onChange?.(editedSource)}>
        {value}
      </button>
      {value === inlineFileMarkdown && (
        <button type="button" onClick={() => onAssetClick?.(inlineFilePath)}>
          Open article attachment
        </button>
      )}
    </>
  ),
}));
vi.mock("../src/web/wiki-panel-controls.js", () => ({
  WikiSelect: ({
    value,
    options,
    onChange,
    label,
  }: {
    value: string;
    options: { label: string; value: string }[];
    onChange: (value: string) => void;
    label: string;
  }) => (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((row) => (
        <option key={row.value} value={row.value}>
          {row.label}
        </option>
      ))}
    </select>
  ),
  WikiConfirm: ({
    open,
    onConfirm,
    onOpenChange,
  }: {
    open: boolean;
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog">
        <button type="button" onClick={onConfirm}>
          Confirm
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          Dismiss
        </button>
      </div>
    ) : null,
  WikiDisclosure: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function View({ edit }: { edit: boolean | "live" }) {
  const current = useQuery({
    queryKey: key,
    queryFn: async () => page,
    initialData: initial,
  }).data;
  const downloads = useAssetDownload(scope.projectId, current.id);
  const Form = edit === "live" ? LivePageForm : PageForm;
  return edit ? (
    <Form
      scope={{ ...scope }}
      page={current}
      formKey={host.id}
      parentId={null}
      guard={{ current: null }}
      onLeave={vi.fn()}
      onCancel={vi.fn()}
      onSave={vi.fn()}
    />
  ) : (
    <PageHistory
      scope={scope}
      page={current}
      canRestore={canRestore}
      onClose={vi.fn()}
      onAssetClick={downloads.onAssetClick}
    />
  );
}
async function render(edit: boolean | "live" = false) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <View edit={edit} />
      </QueryClientProvider>,
    ),
  );
}
const button = (text: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.includes(text) || b.getAttribute("aria-label") === text,
  );
async function until(predicate: () => boolean) {
  await vi.waitFor(
    async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      expect(predicate()).toBe(true);
    },
    { interval: 10 },
  );
}
async function click(text: string) {
  await until(() => Boolean(button(text)));
  await act(async () => {
    button(text)?.click();
  });
}
beforeEach(() => {
  editedSource = "Draft";
  locale = "en-US";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("open", () => null);
  host = document.createElement("div");
  host.id = crypto.randomUUID();
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  page = initial;
  files = [file];
  legacy = false;
  canRestore = true;
  authorImage = null;
  api.get.mockImplementation(async (path: string) => {
    if (path.split("?")[0].endsWith("/tags")) return [];
    if (path.split("?")[0].endsWith("/tags/access")) return { create: false, update: false, remove: false };
    if (path.endsWith("/review/summary")) return { revision: page.revision, pending: 0, anchors: [] };
    if (path.split("?")[0].endsWith("/documents"))
      return page.revision === 2 ? [] : [{ id: "doc", title: "Remote link", url: "/docs" }];
    if (path.includes("/related-tasks?"))
      return {
        items: page.revision === 2 ? [] : [{ taskId: "task", manual: true, count: 0 }],
        nextOffset: null,
      };
    if (path.includes("/revisions"))
      return [
        page,
        {
          ...initial,
          revision: 1,
          materials: legacy
            ? null
            : {
                assets: [file],
                taskIds: [],
                documents: [],
                unavailableTasks: 0,
              },
        },
      ].map((row) => ({ ...row, createdAt: initial.updatedAt }));
    if (path.includes("/download")) return { url: "https://example.test/signed" };
    return files;
  });
  api.patch.mockResolvedValue(initial);
  api.delete.mockImplementation(async () => {
    files = [];
    page = { ...page, revision: page.revision + 1 };
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  if (Element.prototype.getAnimations === animations) Reflect.deleteProperty(Element.prototype, "getAnimations");
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps a rejected new draft bound to its original workspace", async () => {
  const onSave = vi.fn();
  api.post.mockRejectedValueOnce(Object.assign(new Error("Moved"), { status: 404 }));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <PageForm
          scope={{ ...scope, workspaceId: "source & team" }}
          formKey={host.id}
          parentId={null}
          guard={{ current: null }}
          onLeave={vi.fn()}
          onCancel={vi.fn()}
          onSave={onSave}
        />
      </QueryClientProvider>,
    ),
  );
  const title = host.querySelector("input");
  if (!title) throw new Error("Missing title field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(title, "New draft");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Save");
  await until(() => !!host.querySelector('[role="alert"]'));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages?expectedWorkspaceId=source+%26+team", {
    parentId: null,
    title: "New draft",
    content: "",
  });
  expect(onSave).not.toHaveBeenCalled();
  expect(hasDraft(scope.userId, host.id)).toBe(true);
});

it.each([true, "live"] as const)(
  "keeps the draft until a replacement is explicitly selected (edit %s)",
  async (edit) => {
    const first = { id: "first", name: "Team", color: "#123456" };
    let current = first;
    const get = api.get.getMockImplementation();
    api.get.mockImplementation(async (path: string) => {
      if (path.includes("/tags/access?")) return { update: true };
      if (path.includes("/tags?")) return [{ ...current, count: 0, version: 1 }];
      return get?.(path);
    });
    const room = new Y.Doc();
    const session = {
      generation: "room",
      peers: [],
      update: encode(Y.encodeStateAsUpdate(room)),
      vector: encode(Y.encodeStateVector(room)),
    };
    room.destroy();
    const selections: unknown[] = [];
    const save = async (_path: string, input: { tagColors?: unknown[]; labels?: { colors: unknown[] } }) => {
      if (edit === "live" && !input.labels) return session;
      selections.push(input.labels?.colors ?? input.tagColors);
      if (selections.length === 1)
        throw Object.assign(new Error("wiki_label_selection_changed"), {
          status: 409,
        });
      return edit === "live" ? session : page;
    };
    api.post.mockResolvedValueOnce({ ...session, page }).mockImplementation(save);
    api.patch.mockImplementation(save);
    await render(edit);
    await until(() => !!host.querySelector(".wiki-label-trigger"));
    await click("Edit labels");
    await act(async () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Team"]')?.click());
    if (edit === true) {
      const original = button("Initial")?.textContent ?? "";
      expect(original).toContain("Team");
      editedSource = original.replace('"Team"', '"eam","Other"');
      await click("Initial");
      await click("Edit labels");
      await act(async () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Other"]')?.click());
      await act(async () =>
        document
          .querySelector<HTMLInputElement>(".wiki-label-picker input")
          ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      );
      editedSource = original;
      await click("Initial");
    }
    current = { ...first, id: "second" };
    const submit = edit === "live" ? "Done" : "Save";
    await click(submit);
    await until(() => host.textContent.includes("renamed or deleted"));
    await click("Edit labels");
    const option = () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Team"]');
    expect(option()).toBeTruthy();
    await act(async () => option()?.click());
    await act(async () => option()?.click());
    await click(submit);
    await until(() => selections.length === 2);
    expect(selections).toEqual([[first], [current]]);
    if (edit === true) {
      editedSource = '---\ntags: ["New"]\n---\nEdited';
      await click("Initial");
      await click(submit);
      expect(selections[2]).toEqual([]);
    }
  },
);

it("waits for an upload and saves the draft with the refreshed page revision", async () => {
  files = [];
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  api.post.mockImplementationOnce(async () => {
    await pending;
    files = [file];
    page = { ...initial, revision: 3 };
    return file;
  });
  await render(true);
  await click("Initial");
  const input = host.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("Missing file field");
  const attachment = new File(["OK"], file.filename, { type: file.mimeType });
  Object.defineProperty(attachment, "arrayBuffer", {
    value: async () => new Uint8Array([79, 75]).buffer,
  });
  Object.defineProperty(input, "files", { value: [attachment] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(() => button("Save")?.disabled === true);
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/assets?expectedWorkspaceId=w", {
    filename: file.filename,
    mimeType: file.mimeType,
    base64: "T0s=",
  });
  await act(async () => resume());
  await until(() => !!button("Insert link") && !button("Save")?.disabled);
  await click("Insert link");
  await click("Save");
  expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
    title: "Title",
    content: "Draft\n\n[note.txt](/api/plugins/wiki/projects/p/pages/one/assets/f/download)",
    expectedRevision: 3,
  });
});

it("keeps local edits and advances the save revision after a confirmed unlink", async () => {
  await render(true);
  await click("Initial");
  await click("Unlink note.txt");
  expect(api.delete).not.toHaveBeenCalled();
  await click("Dismiss");
  expect(api.delete).not.toHaveBeenCalled();
  await click("Unlink note.txt");
  await click("Confirm");
  await until(() => !button("note.txt") && !button("Save")?.disabled);
  await click("Save");
  expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
    title: "Title",
    content: "Draft",
    expectedRevision: 3,
  });
});
it.each([{ title: "Other title" }, { content: "Concurrent text" }])(
  "keeps the original base when a concurrent edit arrives %j",
  async (change) => {
    await render(true);
    await click("Initial");
    page = { ...initial, revision: 3, ...change };
    await act(async () => {
      await client.invalidateQueries({ queryKey: key });
    });
    await until(() => client.getQueryData<WikiPage>(key)?.revision === 3);
    await click("Save");
    expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
      title: "Title",
      content: "Draft",
      expectedRevision: 2,
    });
  },
);
it("changes the language of an open comparison without changing the selected version", async () => {
  await render();
  await click("Revision 1");
  await click("Compare");
  locale = "ru-RU";
  await render();
  const t = translate(locale);
  expect(button(t("comparisonCompare"))?.getAttribute("aria-pressed")).toBe("true");
  expect(button(t("comparisonSwap"))).toBeDefined();
  expect(button(t("restoreRevision"))).toBeDefined();
  expect(document.querySelector(".wiki-history-entry[aria-current]")?.textContent).toContain(
    t("revision", { number: 1 }),
  );
  expect(document.querySelector(".wiki-history-entry time")?.textContent).toBe(
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(initial.updatedAt)),
  );
  expect(document.body.textContent).toContain(file.filename);
  expect(document.body.textContent).toContain(initial.title);
  expect(api.post).not.toHaveBeenCalled();
});

it("uses historical file membership and invalidates confirmation on refetch", async () => {
  await render();
  await click("Revision 1");
  await click("note.txt");
  expect(api.get).toHaveBeenCalledWith("/projects/p/pages/one/assets/f/download?revision=1");
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  page = { ...initial, revision: 3 };
  await act(async () => {
    await client.invalidateQueries({ queryKey: wikiKey(scope) });
  });
  await until(() => !button("Confirm"));
  expect(document.body.textContent).toContain(translations["en-US"].restoreConflict);
  expect(api.post).not.toHaveBeenCalled();
});
it("lets the reviewer omit a renamed historical identity after recreation fails", async () => {
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    const result = await get?.(path);
    return path.includes("/revisions")
      ? result.map((row: { revision: number }) => ({
          ...row,
          missingTags: row.revision === 1,
        }))
      : result;
  });
  api.post
    .mockRejectedValueOnce(Object.assign(new Error("wiki_tag_name_taken"), { status: 409 }))
    .mockResolvedValueOnce({ ...initial, revision: 3 });
  await render();
  await click("Revision 1");
  const selectChoice = async (label: string) => {
    const input = [...document.querySelectorAll("label")]
      .find((el) => el.textContent === label)
      ?.querySelector("input");
    expect(input).toBeTruthy();
    await act(async () => input?.click());
  };
  await selectChoice(translations["en-US"].labelRecreate);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => !button("Confirm"));
  expect(document.body.textContent).not.toContain(translations["en-US"].restoreConflict);
  expect(document.body.textContent).toContain("already in use");
  await selectChoice(translations["en-US"].labelOmit);
  await click("Restore this revision");
  await click("Confirm");
  expect(api.post.mock.calls.map(([, body]) => body)).toEqual([
    { expectedRevision: 2, deletedTags: "recreate" },
    { expectedRevision: 2, deletedTags: "omit" },
  ]);
});

it("requires a fresh review after a rejected restore and explains legacy revisions", async () => {
  legacy = true;
  api.post.mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }));
  await render();
  await click("Revision 1");
  expect(document.body.textContent).toContain(translations["en-US"].legacyMaterials);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => !button("Confirm"));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/revisions/1/restore?expectedWorkspaceId=w", {
    expectedRevision: 2,
  });
  expect(button("Restore this revision")?.disabled ?? true).toBe(true);
  expect(document.body.textContent).toContain(translations["en-US"].restoreConflict);
});

it("paginates the task panel on demand and drops all links after fresh authorization fails", async () => {
  const { WikiTaskPanel } = await import("../src/web/task-panel.js");
  let access = true;
  api.get.mockImplementation(async (path: string) => {
    if (!access) throw Object.assign(new Error("Moved"), { status: 404 });
    if (path === "/projects/p/access?expectedWorkspaceId=w") return { canWrite: false, canRestore: false };
    return path.includes("afterId=")
      ? {
          items: [
            {
              ...initial,
              id: "two",
              title: "Manual only",
              count: 0,
              manual: true,
            },
          ],
          next: null,
        }
      : {
          items: [{ ...initial, title: "Mentioned", count: 2, manual: false }],
          next: { title: "Mentioned", id: initial.id },
        };
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <WikiTaskPanel workspaceId="w" projectId="p" taskId="t" />
      </QueryClientProvider>,
    ),
  );
  await until(() => Boolean(button("More linked pages")));
  expect(api.get.mock.calls.filter(([url]) => url.includes("/related-pages?"))).toHaveLength(1);
  expect(document.querySelector(".wiki-related-page-count")?.getAttribute("href")).toContain("&task=t");
  await click("More linked pages");
  await until(() => document.querySelectorAll(".wiki-linked-page").length === 2);
  expect(document.querySelectorAll(".wiki-related-page-count")).toHaveLength(1);
  access = false;
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ["wiki", "u", "w", "p", "task-pages", "t"],
    });
  });
  await until(() => !document.querySelector(".wiki-linked-page"));
  expect(document.body.textContent).not.toContain("Manual only");
});

it("shows only readable task occurrences from the selected revision, including legacy content", async () => {
  const card = ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"task"}}';
  const old = {
    ...initial,
    revision: 1,
    createdAt: initial.updatedAt,
    content: [card, card].join("\n\n"),
    materials: null,
  };
  api.get.mockResolvedValue([{ ...old, revision: 2, content: "Current article" }, old]);
  api.post.mockResolvedValue(["task"]);
  await render();
  await click("Revision 1");
  const count = () => document.querySelector('.wiki-history-materials [title="Occurrences · 2"]');
  await until(() => Boolean(count()));
  expect(document.querySelector(".wiki-history-materials")?.textContent).toContain("Check changes");
  expect(document.querySelector(".wiki-panel-notice")?.textContent).toContain("material history");
  api.post.mockResolvedValue([]);
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...key.slice(0, -2), "revision-tasks"],
    });
  });
  await until(() => !count());
});

it("compares two non-head revisions, swaps sides and restores the selected revision against the head", async () => {
  const materials = {
    assets: [],
    taskIds: [],
    documents: [],
    unavailableTasks: 0,
  };
  const head = {
    ...initial,
    createdAt: initial.updatedAt,
    revision: 4,
    materials,
  };
  const revisions = [
    head,
    {
      ...head,
      revision: 3,
      title: "Draft",
      content: "First result",
      materials: { ...materials, taskIds: ["task"] },
    },
    { ...head, revision: 2, content: "Second result", restoredFrom: 1 },
    { ...head, revision: 1 },
  ];
  page = head;
  api.get.mockResolvedValue(revisions);
  api.post.mockImplementation(async (path: string) =>
    path.includes("/readable-task-ids") ? ["task"] : { ...head, revision: 5 },
  );
  await render();
  await click("Revision 3");
  await click("Compare");
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Compare from"]');
  expect(select).toBeTruthy();
  await act(async () => {
    if (select) {
      select.value = "1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  expect(document.querySelector('[data-side="before"]')?.textContent).toContain("Initial");
  const newSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Compare from"]');
  await act(async () => {
    if (newSelect) {
      newSelect.value = "2";
      newSelect.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const pane = (side: string) => document.querySelector(`[data-side="${side}"]`);
  expect(pane("before")?.textContent).toContain("Second result");
  expect(pane("after")?.textContent).toContain("First result");
  await until(() => Boolean(pane("after")?.textContent?.includes("Check changes")));
  expect(pane("before")?.textContent).toContain("Robin");
  expect(pane("before")?.textContent).toContain("Restored from revision 1");
  await click("Next change");
  expect(document.body.textContent).toContain("2 of 3");
  await click("Compare Markdown source");
  expect(pane("before")?.querySelector("pre")?.textContent).toBe("Second result");
  await click("Compare Markdown source");
  expect(pane("before")?.querySelector("pre")).toBeNull();
  await click("Swap revisions");
  expect(pane("before")?.textContent).toContain("First result");
  expect(pane("after")?.textContent).toContain("Second result");
  expect(api.post.mock.calls.every(([path]) => path.includes("/readable-task-ids"))).toBe(true);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => api.post.mock.calls.some(([path]) => path.includes("/restore?")));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/revisions/2/restore?expectedWorkspaceId=w", {
    expectedRevision: 4,
  });
});

it("allows readers to inspect older batches without offering restore", async () => {
  canRestore = false;
  page = { ...initial, revision: 21 };
  const history = Array.from({ length: 21 }, (_, i) => ({
    ...page,
    revision: 21 - i,
    createdAt: page.updatedAt,
    content: `Body ${21 - i}`,
  }));
  api.get.mockImplementation(async (path: string) =>
    path.includes("before=2") ? history.slice(20) : history.slice(0, 20),
  );
  await render();
  await click("Load older revisions");
  await until(() => document.querySelectorAll(".wiki-history-entry").length === 21);
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".wiki-history-entry")[20].click());
  expect(api.get).toHaveBeenCalledWith("/projects/p/pages/one/revisions?limit=20&before=2");
  expect(document.querySelector(".wiki-history-body")?.textContent).toContain("Body 1");
  await click("Compare");
  expect(button("Restore this revision")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

const animations = () => [];
async function renderDocument(canWrite = false, compact = false, hash: string | null = null) {
  Element.prototype.getAnimations ??= animations;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <nav>Workspace</nav>
        <section className="wiki-main">
          <WikiEntityProvider scope={scope}>
            <WikiReaderLayoutContext.Provider
              value={{
                compact,
                register: () => {},
                openPages: () => {},
                open: false,
                pagesId: "test-pages",
              }}
            >
              <WikiLocation.Provider value={hash ? { hash } : null}>
                <WikiDocument
                  page={page}
                  pages={[page]}
                  projectName="Team"
                  scope={scope}
                  canWrite={canWrite}
                  canRestore={false}
                  onEdit={vi.fn()}
                  onNewChild={vi.fn()}
                  onTrash={vi.fn()}
                />
              </WikiLocation.Provider>
            </WikiReaderLayoutContext.Provider>
          </WikiEntityProvider>
        </section>
      </QueryClientProvider>,
    ),
  );
  await until(() => !!host.querySelector('.wiki-author-avatar[aria-label="Robin"]'));
}

it("refreshes materials for a remote revision without refetching on unchanged reads", async () => {
  await renderDocument();
  const calls = api.get.mock.calls.length;
  await renderDocument();
  expect(api.get.mock.calls).toHaveLength(calls);
  expect(host.textContent).toContain(file.filename);
  files = [{ ...file, filename: "updated.txt" }];
  page = { ...page, revision: 3 };
  await renderDocument();
  await until(() => host.textContent.includes("updated.txt"));
  expect(host.textContent).not.toContain(file.filename);
  expect(host.textContent).toContain("Remote link");
  await until(() => host.textContent.includes("Check changes"));
});

it("refreshes live uploads after sync and coalesces rapid confirmed revisions", async () => {
  const room = new Y.Doc();
  const session = {
    generation: "room",
    update: encode(Y.encodeStateAsUpdate(room)),
    vector: encode(Y.encodeStateVector(room)),
    peers: [],
  };
  room.destroy();
  let complete!: (result: unknown) => void;
  const firstSync = new Promise((resolve) => {
    complete = resolve;
  });
  api.post
    .mockResolvedValueOnce({ ...session, page })
    .mockReturnValueOnce(firstSync)
    .mockResolvedValue(session);
  await render("live");
  await until(() => host.textContent.includes(file.filename) && api.post.mock.calls.length >= 2);
  expect(api.post.mock.calls.slice(0, 2).map(([path]) => path)).toEqual([
    "/projects/p/pages/one/sync/open?expectedWorkspaceId=w",
    "/projects/p/pages/one/sync?expectedWorkspaceId=w",
  ]);
  const fileReads = () => api.get.mock.calls.filter(([url]) => url.includes("/assets?")).length;
  expect(fileReads()).toBe(1);
  files = [{ ...file, filename: "shared.txt" }];
  page = { ...page, revision: 3 };
  await act(async () => complete({ ...session, page }));
  await until(() => host.textContent.includes("shared.txt"));
  expect(fileReads()).toBe(2);
  vi.useFakeTimers();
  try {
    for (const revision of [3, 4, 5]) {
      await act(async () => {
        client.setQueryData(key, { ...page, revision, content: "Editing" });
        await vi.advanceTimersByTimeAsync(25);
      });
    }
    expect(fileReads()).toBe(2);
    await act(async () => vi.advanceTimersByTimeAsync(1600));
    expect(fileReads()).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it("expands the same read-only page without a visual editor and lets history consume Escape first", async () => {
  await renderDocument();
  const main = host.querySelector<HTMLElement>(".wiki-main");
  const nav = host.querySelector("nav");
  const trigger = button("Enter full screen");
  const content = button("Initial");
  if (!main || !nav || !trigger || !content) throw new Error("Missing reader");
  expect(trigger.closest(".wiki-meta .wiki-reader-tools")).toBeTruthy();
  expect(host.querySelector(".wiki-review-tools")).toBeNull();
  expect(button(translate(locale)("editPage"))).toBeUndefined();
  await click("Enter full screen");
  expect(main.hasAttribute("data-fullscreen")).toBe(true);
  expect(document.activeElement).toBe(trigger);
  expect(button("Exit full screen")).toBe(trigger);
  expect(nav.inert).toBe(true);
  const pressEscape = (target: Element) =>
    act(async () => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  // A modal can hide the page before focus moves into its portal.
  main.setAttribute("aria-hidden", "true");
  await pressEscape(trigger);
  expect(main.hasAttribute("data-fullscreen")).toBe(true);
  main.removeAttribute("aria-hidden");
  await click("History");
  await until(() => !!button("Revision 1"));
  const popup = document.querySelector(".wiki-history");
  if (!popup) throw new Error("Missing history dialog");
  await pressEscape(popup);
  await until(() => !document.querySelector(".wiki-history"));
  expect(main.hasAttribute("data-fullscreen")).toBe(true);
  await pressEscape(document.activeElement ?? main);
  expect(main.hasAttribute("data-fullscreen")).toBe(false);
  expect(nav.inert).toBe(false);
  expect(button("Initial")).toBe(content);
  expect(api.post).not.toHaveBeenCalled();
  expect(api.patch).not.toHaveBeenCalled();
});

it("groups the localized toggle with review on an empty page and releases navigation on unmount", async () => {
  locale = "ru-RU";
  page = { ...initial, content: "" };
  await renderDocument(true);
  const nav = host.querySelector("nav");
  const t = translate(locale);
  const trigger = button(t("editorEnterFullScreen"));
  expect(host.querySelector(".wiki-reader-tools > .wiki-review-tools + button")).toBe(trigger);
  await click(t("editorEnterFullScreen"));
  expect(nav?.inert).toBe(true);
  await click(t("editorExitFullScreen"));
  expect(document.activeElement).toBe(trigger);
  expect(nav?.inert).toBe(false);
  await click(t("editorEnterFullScreen"));
  await act(async () => root.render(null));
  expect(nav?.inert).toBe(false);
});

it("keeps the compact reader download fallback and errors visible from the article", async () => {
  page = { ...page, content: inlineFileMarkdown };
  await renderDocument(false, true);
  await click("Open article attachment");
  const fallback = 'a[href="https://example.test/signed"]';
  await until(() => !!host.querySelector(fallback));
  expect(host.querySelector(fallback)?.closest("[hidden]")).toBeNull();

  api.get.mockRejectedValueOnce(new Error("download unavailable"));
  await click("Open article attachment");
  await until(() => host.querySelector('[role="alert"]')?.textContent === translations["en-US"].downloadFailed);
  expect(host.querySelector('[role="alert"]')?.closest("[hidden]")).toBeNull();
  expect(host.querySelector(fallback)).toBeNull();
});

it("keeps historical download fallback and errors inside the history dialog only", async () => {
  files = [];
  await renderDocument();
  await click("History");
  await click("Revision 1");
  await click("note.txt");
  const link = 'a[href="https://example.test/signed"]';
  await until(() => !!document.querySelector(link));
  expect(document.querySelector(`.wiki-history ${link}`)).toBeTruthy();
  expect(host.querySelector(link)).toBeNull();
  api.get.mockRejectedValueOnce(new Error("Removed"));
  await click("note.txt");
  await until(() => !!document.querySelector(".wiki-history [role=alert]"));
  expect(document.querySelector(".wiki-history [role=alert]")?.textContent).toBe(translations["en-US"].downloadFailed);
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("only displays same-origin author images and falls back to initials", async () => {
  authorImage = "//external.test/visitor.png";
  await renderDocument();
  expect(host.querySelector(".wiki-author-avatar img")).toBeNull();
  expect(host.querySelector(".wiki-author-avatar")?.textContent).toBe("R");
  authorImage = "/avatar/member.png";
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    });
  });
  await until(() => !!host.querySelector(".wiki-author-avatar img"));
  expect(host.querySelector<HTMLImageElement>(".wiki-author-avatar img")?.src).toBe(location.origin + authorImage);
});

it("reveals nested collapsed details before scrolling to a change", async () => {
  page = { ...initial, title: "New title", content: "New text" };
  await render();
  await click("Compare");
  const pane = document.querySelector('[data-side="after"] .wiki-history-body');
  const marker = document.createElement("span");
  marker.dataset.wikiChange = "1";
  const scroll = vi.fn(() => marker.closest("[hidden]"));
  marker.scrollIntoView = scroll;
  let child = marker;
  for (let i = 0; i < 2; i++) {
    const details = document.createElement("div"),
      button = document.createElement("button"),
      content = document.createElement("div");
    details.dataset.type = "details";
    content.dataset.type = "detailsContent";
    content.hidden = true;
    button.addEventListener("click", () => {
      details.classList.toggle("is-open");
      content.hidden = !content.hidden;
    });
    content.append(child);
    details.append(button, content);
    child = details;
  }
  pane?.append(child);
  await click("Next change");
  await until(() => scroll.mock.calls.length > 0);
  expect(scroll.mock.results[0].value).toBeNull();
});

it("compares both complete headers and submits the reviewed label's chosen color", async ({ onTestFinished }) => {
  // jsdom has no native modal dialog implementation.
  Object.assign(HTMLDialogElement.prototype, { showModal() {}, close() {} });
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });
  const prefix = "\ufeff---\r\n# retain comment\r\ncustom: original\r\n---\r\n";
  const latest = {
    ...initial,
    title: "Remote title",
    content: prefix.replace("original", 'remote\r\ntags: ["Remote"]') + "Remote body\r\n",
    revision: 3,
  };
  client.setQueryData(key, { ...initial, content: prefix + "Body" });
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    const url = new URL(path, "https://example.test");
    if (url.pathname === "/projects/p/tags/access") {
      expect(url.searchParams.getAll("expectedWorkspaceId")).toEqual(["w"]);
      return { update: true, create: true, remove: false };
    }
    if (url.pathname === "/projects/p/pages/one") {
      expect(url.searchParams.get("expectedWorkspaceId")).toBe("w");
      return latest;
    }
    return get?.(path);
  });
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await until(() => !!host.querySelector(".wiki-label-trigger"));
  await click("Edit labels");
  const field = document.querySelector<HTMLInputElement>(".wiki-label-picker input");
  if (!field) throw new Error("Missing labels field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "Colour");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const dialog = host.querySelector("dialog");
  const tint = dialog?.querySelector<HTMLInputElement>("input[type=color]");
  if (!dialog || !tint) throw new Error("Missing label color picker");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(tint, "#345678");
    tint.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saveLabel = Array.from(dialog.querySelectorAll("button")).find((el) => el.textContent === "Save");
  await act(async () => saveLabel?.click());
  await click("Save");
  await until(() => !!button("Review draft against revision"));
  const draftPrefix = prefix.replace("original\r\n", 'original\r\ntags: ["Colour"]\r\n');
  expect([...host.querySelectorAll("pre")].map((el) => el.textContent)).toEqual([
    prefix.replace("original", 'remote\r\ntags: ["Remote"]'),
    draftPrefix,
  ]);
  await click("Review draft against revision");
  expect(host.querySelector<HTMLElement>(".wiki-label-chip i")?.style.backgroundColor).toBe("rgb(52, 86, 120)");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    title: latest.title,
    content: draftPrefix.replace("original", "remote") + "Remote body\r\n",
    tagColors: [{ name: "Colour", color: "#345678" }],
  });
});

it.each([
  ["before", "version: 1\r\n", "tags: ['Local']\r\nversion: 1\r\n"],
  ["after", "version: 1\r\n", "version: 1\r\ntags: ['Local']\r\n"],
  ["first", "", "tags: ['Local']\r\n"],
  ["competing comments", "", "tags: ['Local']\r\n"],
])(
  "reviews disputed labels while keeping the independent version or the draft (%s)",
  async (scenario, baseFields, draftFields) => {
    const body = "Body\r\n";
    const open = "\ufeff---\r\n# shared\r\n",
      close = "---\r\n" + body;
    const base = baseFields ? open + baseFields + close : "\ufeff" + body;
    const mine = "tags: ['Local']\r\n",
      remote = "tags: [Remote]\r\n";
    const latest = {
      ...initial,
      revision: 3,
      content: open + remote + "version: 2\r\n" + close,
    };
    page = { ...initial, content: base };
    client.setQueryData(key, page);
    editedSource = open + draftFields + close;
    if (scenario === "competing comments") editedSource = editedSource.replace("# shared", "# local");
    const get = api.get.getMockImplementation();
    api.get.mockImplementation(async (path: string) =>
      new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
    );
    api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
    await render(true);
    await click(baseFields ? "version:" : "Body");
    await click("Save");
    await click("Review draft against revision");
    if (scenario === "competing comments") {
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(translations["en-US"].draftBoundaryConflict);
      expect(button("Save")?.disabled).toBe(true);
      expect(hasDraft(scope.userId, host.id)).toBe(true);
      expect(api.patch).toHaveBeenCalledTimes(1);
      editedSource = latest.content.replace(remote, mine);
      await click("# local");
      await click("Review draft against revision");
    }
    await click("Save");
    expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
      expectedRevision: 3,
      content: latest.content.replace(remote, mine),
    });
  },
);

it("keeps the saved label spelling and body when explicitly reapplying a disputed version", async () => {
  const base = "\ufeff---\r\nversion: '1'\r\ntags: [Initial]\r\n---\r\nBefore\r\n";
  page = { ...initial, content: base };
  client.setQueryData(key, page);
  editedSource = base.replace("'1'", "'mine'");
  const latest = {
    ...page,
    revision: 3,
    content: base.replace("'1'", "'theirs'").replace("[Initial]", "['Remote']").replace("Before", "After"),
  };
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
  );
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await click("version:");
  await click("Save");
  await click("Review draft against revision");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    content: latest.content.replace("'theirs'", "'mine'"),
  });
});

it("keeps the draft open when applying it would reclassify the other author's body as YAML", async () => {
  const base = "---\nversion: 1\n---\nBody";
  page = { ...initial, content: base };
  client.setQueryData(key, page);
  editedSource = "Body";
  const latest = {
    ...page,
    revision: 3,
    content: base.replace("Body", "---\ntags: [Example]\n---\nBody"),
  };
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
  );
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await click("version:");
  await click("Save");
  await click("Review draft against revision");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Markdown");
  expect(button("Save")?.disabled).toBe(true);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(api.patch).toHaveBeenCalledTimes(1);
  const draftEditor = Array.from(host.querySelectorAll<HTMLButtonElement>(".wiki-panel-editor-field button")).find(
    (button) => button.textContent === "Body",
  );
  if (!draftEditor) throw new Error("Missing retained draft");
  editedSource = "```yaml\n---\ntags: [Example]\n---\n```\n\nBody";
  await act(async () => draftEditor.click());
  await click("Review draft against revision");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    content: editedSource,
  });
});

it("refreshes label access after a refused manual save and keeps the draft", async () => {
  let allowed = true;
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    if (new URL(path, "https://example.test").pathname.endsWith("/tags/access"))
      return { update: allowed, create: allowed, remove: false };
    return get?.(path);
  });
  await render(true);
  await until(() => !!host.querySelector(".wiki-label-trigger"));
  await click("Initial");
  allowed = false;
  api.patch.mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));
  await click("Save");
  await until(() => !!host.querySelector('[role="alert"]'));
  await until(() => !host.querySelector(".wiki-label-trigger"));
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(button("Draft")).toBeTruthy();
  expect(api.patch).toHaveBeenCalledTimes(1);
});

it("uses confirmed material counts in both TOCs and opens a closed section before heading focus", async () => {
  const scroll = vi.fn();
  const priorScroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    await renderDocument();
    await until(
      () => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1",
    );
    const attachmentToggle = host.querySelector<HTMLButtonElement>('[data-material-kind="attachments"] h3 button');
    const documentsToggle = host.querySelector<HTMLButtonElement>('[data-material-kind="documents"] h3 button');
    const attachmentBody = host.querySelector<HTMLElement>('[data-material-kind="attachments"] .wiki-material-body');
    if (!attachmentToggle || !documentsToggle || !attachmentBody) throw new Error("Missing material sections");
    expect(attachmentToggle.getAttribute("aria-expanded")).toBe("true");
    expect(documentsToggle.getAttribute("aria-expanded")).toBe("false");
    for (const selector of [".wiki-toc", ".wiki-toc-mobile"]) {
      const toc = host.querySelector(selector);
      expect(toc?.textContent).toContain("Attachments");
      expect(toc?.textContent).not.toContain("Linked documents");
      expect(toc?.textContent).not.toContain("Linked tasks");
    }
    await act(async () => attachmentToggle.click());
    expect(attachmentBody.hidden).toBe(true);
    const tocAttachment = Array.from(host.querySelectorAll<HTMLButtonElement>(".wiki-toc button")).find(
      (item) => item.textContent === "Attachments",
    );
    if (!tocAttachment) throw new Error("Missing attachment TOC child");
    await act(async () => tocAttachment.click());
    await until(() => document.activeElement === host.querySelector('[data-material-kind="attachments"] h3'));
    expect(attachmentBody.hidden).toBe(false);
    expect(scroll).toHaveBeenCalledWith({ block: "start" });
    files = [];
    await act(async () => {
      await client.invalidateQueries({
        queryKey: [...wikiKey(scope), "assets", page.id],
      });
    });
    await until(
      () => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "0",
    );
    expect(host.querySelector(".wiki-toc")?.textContent).not.toContain("Attachments");
    expect(host.querySelector(".wiki-toc")?.textContent).toContain("Materials");
  } finally {
    if (priorScroll) HTMLElement.prototype.scrollIntoView = priorScroll;
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

it("switches compact reader tabs without unmounting content and opens material TOC destinations", async () => {
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    await renderDocument(false, true);
    await until(
      () => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1",
    );
    const pageTab = host.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
    const materialTab = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (item) => item.textContent === "Materials",
    );
    const materialPanel = host.querySelector<HTMLElement>(".wiki-materials");
    const header = host.querySelector<HTMLElement>(".wiki-document-header");
    const article = host.querySelector<HTMLElement>(".wiki-document-body");
    if (!pageTab || !materialTab || !materialPanel || !header || !article)
      throw new Error("Missing compact reader controls");
    expect(materialPanel.hidden).toBe(true);
    expect(header.hidden).toBe(false);
    await act(async () => pageTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(materialPanel.hidden).toBe(false);
    expect(header.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>(".wiki-toc-mobile")?.hidden).toBe(true);
    expect(host.querySelector(".wiki-document-body")).toBe(article);
    expect(document.activeElement).toBe(materialTab);
    expect(host.querySelector('[aria-label="Collapse all materials"]')).toBeTruthy();
    await act(async () => pageTab.click());
    const tocAttachment = Array.from(host.querySelectorAll<HTMLButtonElement>(".wiki-toc-mobile button")).find(
      (item) => item.textContent === "Attachments",
    );
    if (!tocAttachment) throw new Error("Missing material TOC entry");
    await act(async () => tocAttachment.click());
    await until(() => document.activeElement === host.querySelector('[data-material-kind="attachments"] h3'));
    expect(materialTab.getAttribute("aria-selected")).toBe("true");
    expect(materialPanel.hidden).toBe(false);
    await renderDocument(false, true, "#project=p&page=one&task=task");
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Page");
    await act(async () => materialTab.click());
    page = { ...page, id: "other" };
    await renderDocument(false, true);
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Page");
    await renderDocument(false, false);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(host.querySelector<HTMLElement>(".wiki-materials")?.hidden).toBe(false);
  } finally {
    if (scroll) HTMLElement.prototype.scrollIntoView = scroll;
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

it.each([false, true])("offers attachment upload in the reader only to writers (canWrite=%s)", async (writable) => {
  await renderDocument(writable, true);
  await until(() => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1");
  const assets = host.querySelector('[data-material-kind="attachments"]');
  const attach = translate(locale)("attach");
  expect(Boolean(assets?.querySelector(`button[aria-label="${attach}"]`))).toBe(writable);
  expect(Boolean(assets?.querySelector('input[type="file"]'))).toBe(writable);
  expect(assets?.textContent).not.toContain(translate(locale)("insertAttachment"));
});
