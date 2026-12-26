import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { WikiPage } from "../../../contracts.js";
import type { ReviewProps } from "../../hooks/queries/review/use-review.js";
import { ReviewTools } from "./review-tools.js";
import { wikiKey } from "../../lib/wiki-data.js";
import { translate } from "../../../../tests/translate.js";

const scope = { workspaceId: "workspace", projectId: "project", userId: "me" };
const page: WikiPage = {
  id: "page",
  revision: 4,
  title: "Overview",
  content: "First\n\nLast",
  parentId: null,
  authorId: "me",
  deletedAt: null,
  position: 0,
  updatedAt: "2026-01-01",
};
const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
const author = { createdAt: "2026-01-01", authorId: "other" };
const suggestion = {
  ...author,
  id: "a",
  baseContent: page.content,
  content: "One\n\nLast",
  baseRevision: 4,
  status: "pending",
  note: "Change title",
  groupId: "group",
};
const thread = {
  ...author,
  id: "thread",
  anchor: { from: 1, to: 2, revision: 1, quote: "Removed" },
  mappedAnchor: null,
  comments: [
    {
      ...author,
      updatedAt: author.createdAt,
      id: "comment",
      body: "Look at @[Spoof](user:me)",
    },
  ],
};
vi.mock("@kaneo/plugin-sdk/ui", () => ({
  Button: ({
    size: _size,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
  }) => <button {...props} />,
  Spinner: () => null,
  Separator: () => <span />,
  Textarea: "textarea",
  Input: "input",
  Label: "label",
}));
let t = translate("en-US");
vi.mock("@kaneo/plugin-sdk/web", () => ({
  usePluginApi: () => api,
  useT: () => t,
  useKaneoApi: () => ({
    get: async () => [
      { id: "other", name: "Jordan" },
      { id: "me", name: "Alex" },
    ],
  }),
  isPluginApiError: (e: unknown) => e instanceof Error && "status" in e,
}));
let root: ReturnType<typeof createRoot>, client: QueryClient, host: HTMLElement;
beforeEach(async () => {
  t = translate("en-US");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const rect = new DOMRect(8, 8, 10, 18);
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [rect],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => rect,
  });
  vi.stubGlobal("ClipboardEvent", Event);
  vi.stubGlobal("scrollBy", vi.fn());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(fn, 1));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes")) return { revision: 4, threads: "1", suggestions: "2" };
    if (path.endsWith("/summary")) return { revision: 4, pending: 3, anchors: [] };
    return path.includes("/threads") ? [thread] : [suggestion, { ...suggestion, id: "b", content: "First\n\nTwo" }];
  });
  api.post.mockResolvedValue({ ...page, revision: 5 });
  await renderReview();
});
/** Render the review controls with the current page and optional host callbacks. */
async function renderReview(current = page, props: Omit<ReviewProps, "scope" | "page"> = {}) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={current} {...props} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  vi.unstubAllGlobals();
});
async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
}
function button(name: string, container: ParentNode = document) {
  return [...container.querySelectorAll("button")].find(
    (b) => (b.getAttribute("aria-label") || b.textContent.trim()) === name,
  );
}
async function click(name: string, container: ParentNode = document) {
  const b = button(name, container);
  if (!b) throw Error(`Missing ${name} on ${document.body.textContent}`);
  await act(async () => b.click());
  await settle();
}

/** Dispatch a cancelable keystroke through the focused review control or dialog. */
async function pressKey(target: EventTarget, key: string, modifiers: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers });
  await act(async () => target.dispatchEvent(event));
  await settle();
  return event;
}

/** Hold a synthetic save or write until a test reaches the intended UI state. */
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Value>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function chooseFilter(label: string, value: string) {
  const trigger = button(label);
  expect(trigger?.getAttribute("role")).toBe("combobox");
  await click(label);
  const option = [...document.querySelectorAll<HTMLElement>('.wiki-panel-select-list [role="option"]')].find(
    (item) => item.textContent === value,
  );
  if (!option) throw new Error(`Missing filter option: ${value}`);
  await act(async () => option.click());
  expect(trigger?.textContent).toBe(value);
}

async function refresh(
  rows: (typeof suggestion)[],
  discussions: {
    mappedAnchor?: {
      revision: number;
      from: number;
      to: number;
      quote: string;
    } | null;
    [key: string]: unknown;
  }[] = [thread],
) {
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes"))
      return {
        revision: discussions[0]?.mappedAnchor?.revision ?? 4,
        threads: JSON.stringify(discussions),
        suggestions: JSON.stringify(rows),
      };
    return path.endsWith("/summary")
      ? {
          revision: discussions[0]?.mappedAnchor?.revision ?? 4,
          pending: rows.length + discussions.length,
          anchors: discussions,
        }
      : path.includes("/threads")
        ? discussions
        : rows;
  });
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
    });
  });
  await settle();
}

async function pollFailure(status: number) {
  api.get.mockRejectedValue(Object.assign(new Error("Request failed"), { status }));
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
    });
  });
  await settle();
}
async function enter(label: string, body: string, caret = body.length) {
  const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
  if (!field) throw new Error(`Missing ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, body);
    field.setSelectionRange(caret, caret);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return field;
}

export function switchToRussian() {
  t = translate("ru-RU");
  return t;
}

export {
  scope,
  page,
  api,
  author,
  suggestion,
  thread,
  root,
  client,
  renderReview,
  settle,
  button,
  click,
  chooseFilter,
  pressKey,
  deferred,
  refresh,
  pollFailure,
  enter,
};
