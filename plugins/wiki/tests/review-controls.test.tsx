// @vitest-environment jsdom

import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { act, type ButtonHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import { ReviewTools } from "../src/web/review/index.js";
import { wikiKey } from "../src/web/wiki-data.js";
import { translate } from "./translate.js";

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
    size,
    variant,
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
async function renderReview(current = page) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={current} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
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
function button(name: string) {
  return [...document.querySelectorAll("button")].find(
    (b) => (b.getAttribute("aria-label") || b.textContent.trim()) === name,
  );
}
async function click(name: string) {
  const b = button(name);
  if (!b) throw Error(`Missing ${name} on ${document.body.textContent}`);
  await act(async () => b.click());
  await settle();
}
it("requests only positions and a count until the review opens", async () => {
  expect(api.get.mock.calls.map(([path]) => path)).toEqual([expect.stringMatching(/review\/summary$/)]);
  expect(button("Review")?.textContent).toBe("");
  expect(button("Review")?.title).toBe("Review · Pending: 3");
  await click("Review");
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/suggestions?"));
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/threads?"));
});
it("polls review metadata and reloads only the list that changed", async () => {
  await click("Review");
  const markers = { revision: 4, threads: "1", suggestions: "2" };
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes")) return { ...markers };
    return path.includes("/threads?") ? [thread] : [suggestion];
  });
  const poll = async () => {
    api.get.mockClear();
    await act(async () => {
      await client.refetchQueries({
        queryKey: [...wikiKey(scope), "review", page.id],
        type: "active",
      });
    });
    await settle();
    return api.get.mock.calls.map(([path]) => path);
  };
  expect(await poll()).toEqual([expect.stringMatching(/review\/changes$/)]);
  markers.threads = "3";
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/threads?"),
    expect.stringMatching(/review\/changes$/),
  ]);
  markers.suggestions = "4";
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/suggestions?"),
    expect.stringMatching(/review\/changes$/),
  ]);
  markers.revision = 5;
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/threads?"),
    expect.stringMatching(/review\/changes$/),
  ]);
});
it("discards a mixed review snapshot when replies change during pagination", async () => {
  await click("Review");
  await click("Comments");
  let reads = 0;
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes"))
      return {
        revision: 4,
        threads: reads ? "fresh" : "changing",
        suggestions: "2",
      };
    reads++;
    return [
      {
        ...thread,
        comments: [{ ...thread.comments[0], body: reads === 1 ? "Mixed" : "Complete" }],
      },
    ];
  });
  await act(async () => {
    await client.refetchQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
      type: "active",
    });
  });
  await settle();
  expect(reads).toBe(2);
  expect(document.body.textContent).toContain("Complete");
  expect(document.body.textContent).not.toContain("Mixed");
});
it("checks full details again when a review is reopened with the same markers", async () => {
  await click("Review");
  await click("Close review");
  api.get.mockClear();
  await click("Review");
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/threads?"));
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/suggestions?"));
});
it("switches the review locale without replacing the comment draft or author content", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Follow-up @Alex");
  t = translate("ru-RU");
  await renderReview();
  expect(button(t("reviewClose"))).toBeDefined();
  expect(field.getAttribute("aria-label")).toBe(t("reviewReply"));
  expect(field.value).toBe("Follow-up @Alex");
  expect(button(t("reviewCommentStatus"))?.disabled).toBe(true);
  expect(document.querySelector(".wiki-review-message")?.textContent).toBe("Look at @Alex");
  expect(document.querySelector(".wiki-review-quote")?.textContent).toContain("Removed");
  const date = document.querySelector(".wiki-review-by time");
  expect(date?.getAttribute("title")).toBe(new Date(author.createdAt).toLocaleString("ru-RU"));
  await click(t("reviewSendReply"));
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/thread\/comments\?expectedWorkspaceId=workspace$/), {
    body: "Follow-up @Alex",
  });
});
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
it("keeps translated filter labels separate from discussion states", async () => {
  t = translate("ru-RU");
  await renderReview();
  await click(t("reviewTitle"));
  await click(t("reviewComments"));
  expect(button(t("reviewCommentStatus"))?.textContent).toBe(t("reviewOpen"));
  await chooseFilter(t("reviewCommentStatus"), t("reviewResolved"));
  expect(document.body.textContent).toContain(t("reviewNoResolvedComments"));
  expect(document.querySelector(".wiki-review-comment")).toBeNull();
});
it("filters proposals by status and author and clears the previous selection", async () => {
  await click("Review");
  await refresh([
    suggestion,
    {
      ...suggestion,
      id: "b",
      authorId: "me",
      status: "accepted",
      note: "Mine",
    },
  ]);
  await click("Select all");
  await chooseFilter("Suggestion status", "All");
  expect(button("Accept selected")).toBeUndefined();
  expect(document.querySelectorAll(".wiki-review-item")).toHaveLength(2);
  await chooseFilter("Author", "Alex");
  expect(document.querySelectorAll(".wiki-review-item")).toHaveLength(1);
  expect(document.querySelector(".wiki-review-item")?.textContent).toContain("Mine");
  await chooseFilter("Suggestion status", "Pending");
  expect(document.querySelector(".wiki-review-item")).toBeNull();
  await chooseFilter("Author", "All authors");
  expect(document.querySelector(".wiki-review-item")?.textContent).toContain(suggestion.note);
  expect(api.post).not.toHaveBeenCalled();
});
it("translates proposal status and comparison progress without changing the decision", async () => {
  t = translate("ru-RU");
  await renderReview();
  await click(t("reviewTitle"));
  await refresh([{ ...suggestion, note: "" }]);
  expect(document.querySelector(".wiki-review-item")?.textContent).toContain(t("reviewPending"));
  expect(document.querySelector(".wiki-review-diff [aria-live]")?.textContent).toBe(
    t("comparisonProgress", {
      kind: t("comparisonText"),
      current: 1,
      total: 1,
    }),
  );
  await click(t("reviewReject"));
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/decisions\?expectedWorkspaceId=workspace$/), {
    expectedRevision: 4,
    ids: ["a"],
    decision: "reject",
  });
});
it("sends a grouped proposal without editing the live document", async () => {
  await click("Suggest changes");
  await edit();
  await click("Send suggestions");
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/review\/suggestions\/batch\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({
      baseRevision: 4,
      contents: ["One\n\nLast", "First\n\nTwo"],
      groupId: expect.any(String),
    }),
  );
  expect(client.getQueryData([...wikiKey(scope), "page", "page"])).toBeUndefined();
});
it("translates removed block labels only in the draft preview", async () => {
  t = translate("ru-RU");
  await renderReview({ ...page, content: "First\n\n---\n\nLast" });
  await click(t("reviewSuggest"));
  const surface = document.querySelector<HTMLElement & { editor: Editor }>(".wiki-review-draft .wiki-editor-content");
  if (!surface) throw new Error("Missing proposal editor");
  await act(async () => {
    surface.editor.commands.deleteRange({ from: 7, to: 8 });
  });
  expect(surface.querySelector(".wiki-review-removed")?.textContent).toBe(t("editorDivider"));
  await click(t("reviewSendSuggestions"));
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/review\/suggestions\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({ content: page.content }),
  );
});
it("requires confirmation to discard a draft", async () => {
  await click("Suggest changes");
  await edit();
  await click("Close review");
  expect(document.body.textContent).toContain("Discard draft?");
});
it("shows orphaned discussions and authorizes edits only for the current author", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("Removed");
  expect(document.body.textContent).toContain("@Alex");
  expect(document.body.textContent).not.toContain("Spoof");
  expect(button("Edit comment")).toBeUndefined();
  await click("Resolve");
  expect(api.patch).toHaveBeenCalledWith(
    expect.stringMatching(/review\/threads\/thread\?expectedWorkspaceId=workspace$/),
    { resolved: true },
  );
});
it("accepts a related group in a single guarded request", async () => {
  await click("Review");
  await click("Suggestions");
  await click("Select group");
  await click("Accept selected");
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/review\/decisions\?expectedWorkspaceId=workspace$/), {
    expectedRevision: 4,
    ids: ["a", "b"],
    decision: "accept",
  });
  expect(client.getQueryData([...wikiKey(scope), "page", "page"])).toMatchObject({ revision: 5 });
});
it("does not overwrite a stale page on a failed decision", async () => {
  api.post.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await click("Review");
  await click("Suggestions");
  await click("Accept");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("changed");
  expect(client.getQueryData([...wikiKey(scope), "page", "page"])).toBeUndefined();
});

async function edit() {
  const surface = document.querySelector<HTMLElement & { editor: Editor }>(".wiki-review-draft .wiki-editor-content");
  if (!surface) throw new Error("Missing proposal editor");
  await act(async () => {
    surface.editor.commands.insertContentAt({ from: 1, to: 6 }, "One");
  });
  expect(surface.querySelector(".wiki-review-inserted")?.textContent).toBe("One");
  expect(surface.querySelector(".wiki-review-removed")?.textContent).toBe("First");
  await act(async () => {
    surface.editor.commands.insertContentAt({ from: 6, to: 10 }, "Two");
  });
  expect(surface.editor.state.doc.textContent).toBe("OneTwo");
}
async function anchoredComment() {
  const { Editor } = await import("@tiptap/core");
  const { createWikiExtensions } = await import("../src/web/editor/markdown.js");
  const { openComment } = await import("../src/web/review/index.js");
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createWikiExtensions(),
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }],
    },
  });
  const flush = vi.fn(async () => ({ ...page, revision: 7 }));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={page} editor={editor} flush={flush} />
      </QueryClientProvider>,
    ),
  );
  editor.commands.setTextSelection({ from: 1, to: 6 });
  await act(async () => openComment(editor));
  await settle();
  await enter("Add comment", "Check this");
  return {
    flush,
    close: async () => {
      await act(async () => root.render(null));
      editor.destroy();
      element.remove();
    },
  };
}
it("waits for autosave and sends the selected text and revision", async () => {
  const { flush, close } = await anchoredComment();
  await click("Post comment");
  expect(flush).toHaveBeenCalledOnce();
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/review\/threads\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({
      body: "Check this",
      anchor: {
        format: "body-v1",
        revision: 7,
        from: 1,
        to: 6,
        quote: "First",
      },
    }),
  );
  await close();
});
it("offers an explicit page comment after an anchor conflict without dropping the draft", async () => {
  const { close } = await anchoredComment();
  try {
    api.post.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
    await click("Post comment");
    expect(button("Post comment")?.disabled).toBe(true);
    await click("Comment on entire page");
    await click("Post comment");
    expect(api.post).toHaveBeenLastCalledWith(expect.stringMatching(/threads\?expectedWorkspaceId=workspace$/), {
      body: "Check this",
      anchor: undefined,
      suggestionId: undefined,
    });
  } finally {
    await close();
  }
});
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
it("lets authors remove their own comments without deleting replies by others", async () => {
  await click("Review");
  await click("Comments");
  const root = {
    ...thread,
    authorId: scope.userId,
    comments: [{ ...thread.comments[0], id: "mine", authorId: scope.userId }],
  };
  await refresh([], [root]);
  expect(button("Delete thread")).toBeDefined();
  await refresh([], [{ ...root, comments: [...root.comments, ...thread.comments] }]);
  expect(button("Delete thread")).toBeUndefined();
  expect(button("Delete comment")).toBeDefined();
});
it("keeps decisions pinned to the suggestion under review during refresh", async () => {
  await click("Review");
  await refresh([{ ...suggestion, id: "new", note: "Updated" }, suggestion]);
  await click("Accept");
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/decisions\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({ ids: ["a"] }),
  );
});
it("requires a fresh selection if another reviewer rejected the current suggestion", async () => {
  await click("Review");
  await click("Select group");
  await refresh([
    { ...suggestion, status: "rejected" },
    { ...suggestion, id: "b" },
  ]);
  expect(button("Accept")).toBeUndefined();
  expect(button("Accept selected")?.disabled ?? true).toBe(true);
  const second = document.querySelector<HTMLButtonElement>(".wiki-review-item button");
  if (!second) throw new Error("Missing row");
  await act(async () => second.click());
  await click("Reject");
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/decisions\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({ ids: ["b"] }),
  );
});
it("never groups proposals from different users or source revisions", async () => {
  await click("Review");
  await refresh([
    suggestion,
    { ...suggestion, id: "b" },
    { ...suggestion, id: "other", authorId: "me" },
    { ...suggestion, id: "past", baseRevision: 1 },
  ]);
  await click("Select group");
  await click("Accept selected");
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/decisions\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({ ids: ["a", "b"] }),
  );
});
it("keeps an unsent reply visible after resolution and notifies the host about the draft", async () => {
  const onBusyChange = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={page} onBusyChange={onBusyChange} />
      </QueryClientProvider>,
    ),
  );
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Unsent text");
  await refresh([], [{ ...thread, resolvedAt: "today" }]);
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')?.value).toBe("Unsent text");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  await refresh([], []);
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')?.value).toBe("Unsent text");
  await click("Cancel");
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
});
it("retains mapped highlights during autosave and ignores stale coordinates", async () => {
  const { Editor } = await import("@tiptap/core");
  const { createWikiExtensions } = await import("../src/web/editor/markdown.js");
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createWikiExtensions(),
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }],
    },
  });
  async function render(revision: number, unsaved = false) {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <ReviewTools scope={scope} page={{ ...page, revision }} editor={editor} unsaved={unsaved} />
        </QueryClientProvider>,
      ),
    );
  }
  await render(4);
  const old = {
    ...thread,
    mappedAnchor: { from: 1, to: 6, revision: 4, quote: "First" },
  };
  await refresh([], [old]);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await act(async () => {
    editor.commands.insertContentAt(1, "New ");
  });
  await render(4, true);
  await refresh([], [old]);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await render(5);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await refresh(
    [],
    [
      {
        ...old,
        mappedAnchor: {
          ...old.mappedAnchor,
          from: 1,
          to: 4,
          revision: 5,
          quote: "New",
        },
      },
    ],
  );
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("New");
  await act(async () => root.render(null));
  editor.destroy();
  element.remove();
});

async function pollFailure(status: number) {
  api.get.mockRejectedValue(Object.assign(new Error("Request failed"), { status }));
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
    });
  });
  await settle();
}
async function enter(label: string, body: string) {
  const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
  if (!field) throw new Error(`Missing ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, body);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return field;
}
it("keeps a reply and the original discussion usable on a failed refresh", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Follow-up");
  await pollFailure(503);
  expect(document.body.textContent).toContain("@Alex");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("last loaded");
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("Follow-up");
  await click("Send reply");
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/thread\/comments\?expectedWorkspaceId=workspace$/), {
    body: "Follow-up",
  });
});
it("keeps suggested edits intact through a failed refresh and explicit retry", async () => {
  await click("Suggest changes");
  await edit();
  const field = await enter("Note for reviewers (optional)", "Check these changes");
  await pollFailure(502);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("last loaded");
  api.get.mockResolvedValue([]);
  await click("Retry");
  expect(button("Retry")).toBeUndefined();
  expect(field.isConnected).toBe(true);
  await click("Send suggestions");
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/batch\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({
      contents: ["One\n\nLast", "First\n\nTwo"],
      note: "Check these changes",
    }),
  );
});
it("purges hidden discussion and proposal data after a denied summary", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("@Alex");
  await click("Close review");
  await pollFailure(403);
  api.get.mockRejectedValue(Object.assign(new Error("Offline"), { status: 503 }));
  await click("Review");
  expect(button("Comments")?.disabled).toBe(true);
  expect(document.body.textContent).not.toContain("Change title");
  expect(client.getQueryData([...wikiKey(scope), "review", page.id, "snapshot"])).toBeNull();
});
it("hides review data on revoked access even when the next refresh fails", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Hidden");
  await pollFailure(403);
  expect(document.body.textContent).not.toContain("@Alex");
  expect(document.querySelector("textarea")).toBeNull();
  expect(button("New comment")).toBeUndefined();
  await pollFailure(503);
  expect(document.body.textContent).not.toContain("@Alex");
  expect(button("Accept")).toBeUndefined();
});
it("purges the review when one changed list fails offline and the other is denied", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("@Alex");
  api.get
    .mockResolvedValueOnce({ revision: 4, threads: "3", suggestions: "4" })
    .mockRejectedValueOnce(new Error("Offline"))
    .mockRejectedValueOnce(Object.assign(new Error("Denied"), { status: 403 }));
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
    });
  });
  await settle();
  expect(document.body.textContent).not.toContain("@Alex");
  expect(client.getQueryData([...wikiKey(scope), "review", page.id, "snapshot"])).toBeNull();
});
it("fails an offline comment promptly and allows retry", async () => {
  await click("Comment");
  const field = await enter("Add comment", "Offline draft");
  onlineManager.setOnline(false);
  try {
    api.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await click("Post comment");
    expect(api.post).toHaveBeenCalledOnce();
    expect(button("Post comment")?.disabled).toBe(false);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not save");
    expect(field.value).toBe("Offline draft");
  } finally {
    await act(async () => onlineManager.setOnline(true));
  }
});
it("prevents filtering from clearing a pending decision", async () => {
  let finish: () => void = () => {};
  api.post.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await click("Review");
  await click("Reject");
  try {
    for (const label of ["Suggestion status", "Author"]) {
      expect(button(label)?.getAttribute("role")).toBe("combobox");
      expect(button(label)?.disabled).toBe(true);
    }
  } finally {
    await act(async () => finish());
    await settle();
  }
});

it("removes the cached proposal after access is revoked during submission", async () => {
  await click("Suggest changes");
  await edit();
  api.post.mockRejectedValueOnce(Object.assign(new Error("Revoked"), { status: 403 }));
  await click("Send suggestions");
  expect(document.querySelector(".wiki-review-draft")).toBeNull();
  expect(button("Accept")).toBeUndefined();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("no longer available");
});
