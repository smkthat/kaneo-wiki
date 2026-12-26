/** Mount real Wiki navigation against a synthetic host and project-scoped API. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, vi } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import type { RelatedTask } from "../src/domain/task-occurrences.js";
import { WikiWorkspacePage } from "../src/web/components/workspace/wiki-page.js";
import { wikiHref } from "../src/web/lib/navigation.js";
import { forgetDraft } from "../src/web/lib/page-draft.js";
import { stubDomMethods } from "./stub-dom-methods.js";
import { translate } from "./translate.js";

export const t = translate("en-US");
const projects = [
  { id: "p", name: "Library", workspaceId: "w" },
  { id: "q", name: "Workshop", workspaceId: "w" },
];
const labels = [{ id: "guides", name: "Guides", count: 1, color: "#78716c", version: 1 }];

/** Create a page with distinct reader and editor content. */
export function fixturePage(id: string, title: string, position: number, parentId: string | null = null): WikiPage {
  return {
    id,
    title,
    position,
    content: `Notes for ${title}`,
    authorId: null,
    parentId,
    revision: 1,
    updatedAt: "2026-12-01T10:00:00Z",
    deletedAt: null,
  };
}

/** Return a synthetic API error the SDK recognizes. */
export function apiError(status: number) {
  return Object.assign(new Error(`Fixture response: ${status}`), { status });
}

/** Change a controlled field through React's input handler. */
export async function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Mount the workspace against a synthetic host and keep page reads and writes controllable. */
export function setupWikiNavigation(projectId: string, pageId: string | null = null) {
  const originalUrl = location.href;
  history.replaceState(null, "", wikiHref("w", projectId, pageId));
  const pages = new Map([
    ["p", [fixturePage("a", "Overview", 0), fixturePage("b", "Routing", 1)]],
    ["q", [fixturePage("a", "Workshop notes", 0)]],
  ]);
  const fixture = {
    canWrite: true,
    canRead: true,
    failSearch: false,
    readTrash: async (_project: string): Promise<WikiPage[]> => [],
    readRelatedTasks: async (): Promise<RelatedTask[]> => [],
    readPage: async (project: string, id: string): Promise<WikiPage> => {
      const current = pages.get(project)?.find((item) => item.id === id);
      if (!current) throw apiError(404);
      return current;
    },
  };
  const get = vi.fn(async (path: string) => {
    const url = new URL(path, location.origin);
    if (url.pathname === "/project") return projects;
    if (url.pathname === "/task/t") return { id: "t", title: "Check routes", projectId: "p", status: "doing" };
    const [, resource, project, section, id, feature, detail] = url.pathname.split("/");
    if (resource !== "projects") return [];
    if (!project) throw new Error(`Missing fixture project: ${path}`);
    if (!fixture.canRead) throw apiError(403);
    if (section === "access") return { canWrite: fixture.canWrite, canRestore: false };
    if (section === "card-defaults") return {};
    if (section === "tags") return id === "access" ? { create: false, update: false, remove: false } : labels;
    if (section === "trash") return fixture.readTrash(project);
    if (section !== "pages") throw new Error(`Unexpected fixture endpoint: ${path}`);
    if (feature === "review" && detail === "summary") return { revision: 1, pending: 0, anchors: [] };
    if (feature === "review" && detail === "changes") return { revision: 1, threads: "1", suggestions: "1" };
    if (feature === "related-tasks") return { items: await fixture.readRelatedTasks(), nextOffset: null };
    if (feature) return [];
    if (id) return fixture.readPage(project, id);
    const query = url.searchParams.get("q")?.toLowerCase() ?? "";
    const tags = url.searchParams.get("tags");
    if (fixture.failSearch && query) throw apiError(503);
    return pages.get(project)?.filter((item) => item.title.toLowerCase().includes(query) && (!tags || item.id === "b"));
  });
  const post = vi.fn(async (_path: string, _body: unknown): Promise<WikiPage> => {
    // The server directs legacy pages to the Markdown editor.
    throw apiError(422);
  });
  const patch = vi.fn(async (path: string, change: { title: string; content: string; expectedRevision: number }) => {
    const [, , project, , id] = new URL(path, location.origin).pathname.split("/");
    if (!project || !id) throw new Error(`Missing fixture page: ${path}`);
    if (!fixture.canRead || !fixture.canWrite) throw apiError(403);
    const current = await fixture.readPage(project, id);
    const saved = { ...current, title: change.title, content: change.content, revision: current.revision + 1 };
    const documents = pages.get(project);
    if (!documents) throw apiError(404);
    pages.set(
      project,
      documents.map((item) => (item.id === id ? saved : item)),
    );
    return saved;
  });
  const api = { get, post, patch };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: {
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
      Separator: "hr",
      Skeleton: "span",
      Spinner: "span",
      Textarea: "textarea",
    },
    useCurrentUser: () => ({ id: "u" }),
    useT: () => t,
    useOpenTask: () => vi.fn(),
    useKaneoApi: () => api,
    usePluginApi: () => api,
  });
  stubDomMethods(Element.prototype, { getAnimations: () => [] });
  const host = document.createElement("div");
  document.body.append(host);
  let client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    history.replaceState(null, "", originalUrl);
    for (const [project, documents] of pages)
      for (const { id } of documents) forgetDraft(JSON.stringify(["u", JSON.stringify(["w", project, id])]));
    vi.unstubAllGlobals();
  });

  /** Render the actual workspace route. */
  const render = () =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiWorkspacePage workspaceId="w" />
        </QueryClientProvider>,
      ),
    );

  /** Remount with a fresh query cache while preserving the address bar. */
  async function refresh() {
    await act(async () => root.unmount());
    client.clear();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root = createRoot(host);
    await render();
  }

  /** Dispatch a click with the focus a user would give the control. */
  const click = (element: HTMLElement) =>
    act(async () => {
      element.focus();
      element.click();
    });

  /** Locate a button by visible text or accessible label. */
  function button(label: string, within: ParentNode = host) {
    return [...within.querySelectorAll<HTMLButtonElement>("button")].find(
      (element) => (element.getAttribute("aria-label") ?? element.textContent?.trim()) === label,
    );
  }

  /** Retry assertions until React Query and browser navigation have settled. */
  async function until(check: () => void) {
    const deadline = Date.now() + 1_000;
    for (;;) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
      try {
        check();
        return;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
      }
    }
  }

  /** Click a required button once it is rendered. */
  async function press(label: string, within: ParentNode = host) {
    await until(() => expect(button(label, within)).toBeDefined());
    const target = button(label, within);
    if (!target) throw new Error(`Missing button: ${label}`);
    await click(target);
  }

  /** Refetch an observed scope without relying on elapsed polling intervals. */
  const poll = (project: string, ...segments: string[]) =>
    act(async () => {
      await client.refetchQueries({ queryKey: ["wiki", "u", "w", project, ...segments], exact: true });
    });

  /** Read the visible heading and the active sidebar link for a document. */
  function expectDocument(title: string, activeLink: string | null = title) {
    expect(host.querySelector(".wiki-main h1")?.textContent).toBe(title);
    expect(host.querySelector('a[aria-current="page"]')?.textContent ?? null).toBe(activeLink);
  }

  return { pages, fixture, get, post, patch, host, render, refresh, button, click, until, press, poll, expectDocument };
}
