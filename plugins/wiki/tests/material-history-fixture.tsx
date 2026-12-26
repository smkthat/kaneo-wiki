/** Render the reader or editor against synthetic page history, materials and host permissions. */
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import { LivePageForm } from "../src/web/components/live/live-page-form.js";
import { useAssetDownload } from "../src/web/components/materials/page-assets.js";
import { PageForm } from "../src/web/components/editor/page-form.js";
import { PageHistory } from "../src/web/components/reader/page-history.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { translate } from "./translate.js";
import { forgetDraft } from "../src/web/lib/page-draft.js";
export const scope = { workspaceId: "w", projectId: "p", userId: "u" };
export const key = [...wikiKey(scope), "page", "one"];
export const initial: WikiPage = {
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
export const file = { id: "f", filename: "note.txt", size: 2, mimeType: "text/plain" };
export const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
export const inlineFilePath = "/api/plugins/wiki/projects/p/pages/one/assets/f/download";
export const inlineFileMarkdown = `[note.txt](${inlineFilePath})`;

/** Provide per-test settings for the page and its prior revision. */
function defaults() {
  return {
    page: initial,
    files: [file],
    legacy: false,
    canRestore: true,
    missingTags: false,
    editedSource: "Draft",
    authorImage: null as string | null,
    locale: "en-US" as Parameters<typeof translate>[0],
  };
}
export const state = defaults();
export let host: HTMLElement;
export let root: ReturnType<typeof createRoot>;
export let client: QueryClient;

vi.mock("@kaneo/plugin-sdk/ui", () => ({
  Badge: "span",
  Button: ({
    size: _size,
    variant: _variant,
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
        : [{ id: "u", name: "Robin", image: state.authorImage }],
  }),
  useTasks: () => ({
    data: [{ id: "task", title: "Check changes", projectId: "p" }],
  }),
  useOpenTask: () => vi.fn(),
  usePluginApi: () => api,
  isPluginApiError: (error?: Error) => error instanceof Error && "status" in error,
  useT: () => translate(state.locale),
}));
vi.mock("../src/web/components/editor/wiki-editor.js", () => ({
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
      <button type="button" onClick={() => onChange?.(state.editedSource)}>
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
vi.mock("../src/web/components/panel-controls.js", () => ({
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
    queryFn: async () => state.page,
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
      canRestore={state.canRestore}
      onClose={vi.fn()}
      onAssetClick={downloads.onAssetClick}
    />
  );
}
export async function render(edit: boolean | "live" = false) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <View edit={edit} />
      </QueryClientProvider>,
    ),
  );
}
export const button = (text: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.includes(text) || b.getAttribute("aria-label") === text,
  );
export async function until(predicate: () => boolean) {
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
export async function click(text: string) {
  await until(() => Boolean(button(text)));
  await act(async () => {
    button(text)?.click();
  });
}
beforeEach(() => {
  Object.assign(state, defaults());
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("open", () => null);
  host = document.createElement("div");
  host.id = crypto.randomUUID();
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.get.mockImplementation(async (path: string) => {
    const endpoint = path.replace(/\?.*$/, "");
    if (endpoint.endsWith("/tags")) return [];
    if (endpoint.endsWith("/tags/access")) return { create: false, update: false, remove: false };
    if (path.endsWith("/review/summary")) return { revision: state.page.revision, pending: 0, anchors: [] };
    if (endpoint.endsWith("/documents"))
      return state.page.revision === 2 ? [] : [{ id: "doc", title: "Remote link", url: "/docs" }];
    if (path.includes("/related-tasks?"))
      return {
        items: state.page.revision === 2 ? [] : [{ taskId: "task", manual: true, count: 0 }],
        nextOffset: null,
      };
    if (path.includes("/revisions"))
      return [
        state.page,
        {
          ...initial,
          revision: 1,
          missingTags: state.missingTags,
          content: state.missingTags ? "---\ntags: [Archived]\n---\nInitial" : initial.content,
          materials: state.legacy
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
    return state.files;
  });
  api.patch.mockResolvedValue(initial);
  api.delete.mockImplementation(async () => {
    state.files = [];
    state.page = { ...state.page, revision: state.page.revision + 1 };
  });
});
afterEach(async () => {
  try {
    await act(async () => root.unmount());
  } finally {
    forgetDraft(JSON.stringify([scope.userId, host.id]));
    host.remove();
    client.clear();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  }
});
