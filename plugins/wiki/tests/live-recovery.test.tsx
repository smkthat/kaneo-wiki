// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { Editor } from "@tiptap/core";
import { collaborativeExtensions } from "../src/web/lib/live/extensions.js";
import { inspectWikiSource } from "../src/shared/document/markdown-codec.js";
import { createWikiExtensions } from "../src/shared/document/markdown.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import { reviewCodec } from "../src/web/components/review/codec.js";
import { createRoot } from "react-dom/client";
import { expect, it, vi, onTestFinished } from "vitest";
import { patchTags } from "../src/domain/tags.js";
import { seedDocument } from "../src/server/collaboration/document.js";
import { LivePageForm } from "../src/web/components/live/live-page-form.js";
import { type LiveSession, hasPendingSession } from "../src/web/lib/live/session.js";
import type { LeaveGuard } from "../src/web/lib/navigation.js";
import { useProjectAccess } from "../src/web/hooks/queries/use-project-access.js";
import { wikiKey, type WikiScope } from "../src/web/lib/wiki-data.js";
import { PageForm } from "../src/web/components/editor/page-form.js";

const api = vi.hoisted(() => ({
  post: vi.fn(),
  patch: vi.fn(),
  get: vi.fn<(path: string) => Promise<unknown>>(async () => []),
}));
let liveEditor: Editor;
let openedSession: LiveSession | undefined;
const html = "<div>Other editor</div>";
vi.mock("@kaneo/plugin-sdk/web", async (load) => ({
  ...(await load<typeof import("@kaneo/plugin-sdk/web")>()),
  useT: () => (key: string) => key,
  usePluginApi: () => api,
  useKaneoApi: () => api,
}));
vi.mock("@kaneo/plugin-sdk/ui", () => ({
  Button: "button",
  Input: "input",
  Label: "label",
  Spinner: () => null,
}));
vi.mock("../src/web/components/materials/page-assets.js", () => ({
  PageAssets: () => null,
  useAssetDownload: () => ({}),
}));
vi.mock("../src/web/components/materials/page-relations.js", () => ({ PageRelations: () => null }));
vi.mock("../src/web/components/review/review-tools.js", () => ({ ReviewTools: () => null }));
vi.mock("../src/web/components/editor/wiki-editor.js", () => ({
  WikiEditor: ({
    value,
    onChange,
    session,
    onEditor,
  }: {
    value: string;
    onChange?: (value: string) => void;
    session?: LiveSession;
    onEditor?: (editor: Editor | null) => void;
  }) => {
    useEffect(() => {
      openedSession = session;
      if (!session || !onEditor) return;
      const editor = new Editor({
        extensions: [
          ...createWikiExtensions(undefined, { collaborative: true }),
          ...collaborativeExtensions(session, "Author"),
        ],
      });
      liveEditor = editor;
      onEditor(editor);
      return () => {
        editor.destroy();
        onEditor(null);
      };
    }, [session, onEditor]);
    return <textarea value={value} readOnly onClick={() => onChange?.(html)} />;
  },
}));

async function openOfflineDraft(edit: "labels" | "rule" | "text" | "compact") {
  const labels = edit === "labels";
  vi.stubGlobal("ClipboardEvent", Event);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const workspaceId = "work",
    projectId = "project",
    userId = edit;
  const formKey = JSON.stringify([workspaceId, projectId, "page"]);
  const key = JSON.stringify([userId, formKey]);
  const body =
    (edit === "compact" ? ":::wiki syntax 2\n\n" : "") +
    (edit === "rule"
      ? "# Intro\r\n\r\n---\r\n\r\nversion: 1\r\n\r\n---\r\n\r\n__Body__\r\n"
      : "Research &amp; ops __marked__ today\r\n\r\nSecond paragraph\r\n");
  const source = (edit === "rule" ? "\uFEFF" : "\uFEFF---\r\n# keep spacing\r\ntags: []\r\n---\r\n") + body;
  const page = {
    id: "page",
    title: "My title",
    content: source,
    revision: 1,
    position: 0,
    parentId: null,
    authorId: null,
    updatedAt: "",
    deletedAt: null,
  };
  const seed = seedDocument(body);
  const open = {
    page,
    generation: "live",
    vector: seed.vector.toString("base64"),
    update: seed.state.toString("base64"),
  };
  const local = patchTags(source, ["Local"]);
  let current = page;
  let revoked = false;
  api.post.mockImplementation(async (path: string) => {
    if (!path.includes("/sync/open?")) throw new Error("offline");
    if (revoked || current.content === html) throw Object.assign(new Error("open"), { status: revoked ? 403 : 422 });
    return open;
  });
  api.patch.mockImplementation(async (_path: string, value: { content: string }) => {
    current = { ...current, revision: 2, content: value.content };
    return current;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  const guard: { current: LeaveGuard | null } = { current: null };
  const render = async (user: string, project: string, manual = false) => {
    await act(async () => {
      const Form = manual ? PageForm : LivePageForm;
      root.render(
        <QueryClientProvider client={client}>
          <Form
            scope={{ workspaceId, projectId: project, userId: user }}
            formKey={JSON.stringify([workspaceId, project, "page"])}
            page={current}
            parentId={null}
            guard={guard}
            onCancel={() => {}}
            onLeave={() => {}}
            onSave={() => {}}
          />
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      expect(host.textContent).not.toContain("liveOpening");
    });
  };
  const url = vi.fn((_blob: Blob) => "blob:draft");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const NativeURL = URL;
  vi.stubGlobal(
    "URL",
    class extends NativeURL {
      static createObjectURL = url;
      static revokeObjectURL = vi.fn();
    },
  );
  onTestFinished(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      click.mockRestore();
      host.remove();
      client.clear();
      vi.unstubAllGlobals();
      openedSession = undefined;
      vi.resetAllMocks();
    }
  });
  let expectedTree: Editor["state"]["doc"];
  async function checkDownload(blob: Blob) {
    const reader = new FileReader();
    const data = new Promise<ArrayBuffer>((resolve) => {
      reader.onload = () => resolve(reader.result as ArrayBuffer);
    });
    reader.readAsArrayBuffer(blob);
    const saved = labels ? local : source;
    const bytes = new Uint8Array(await data);
    const prefix = splitWikiSource(saved).prefix;
    const downloaded = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    const codec = reviewCodec();
    try {
      expect(inspectWikiSource(codec, splitWikiSource(downloaded).body).toJSON()).toEqual(expectedTree.toJSON());
    } finally {
      codec.destroy();
    }
    expect(splitWikiSource(downloaded).prefix).toBe(prefix);
    return downloaded;
  }
  await render(userId, projectId);
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(openedSession).toBeDefined();
  });
  const session = openedSession;
  if (!session) throw new Error("Expected an open live editor");
  if (!liveEditor.isInitialized)
    await act(() => new Promise<void>((ready) => liveEditor.once("create", () => ready())));

  const recoverDownloads = async () => {
    await act(async () => {
      expectedTree = liveEditor.state.doc;
      await session.sync();
    });
    const ordinary = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "liveDownload");
    expect(ordinary).toBeDefined();
    await act(async () => ordinary?.click());

    await render("peer", projectId, true);
    expect(hasPendingSession(key)).toBe(true);
    await act(async () => host.querySelector("textarea")?.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[type="submit"]')?.click());
    await vi.waitFor(() => expect(current.content).toBe(html));
    revoked = true;
    api.post.mockClear();
    await render(userId, projectId);
    expect(host.textContent).toContain("liveNoAccess");
    expect(host.textContent).not.toContain("liveDownload");
    revoked = false;
    await render("other", projectId);
    expect(host.querySelector("textarea")?.value).toBe(html);
    await render(userId, "other");
    expect(host.querySelector("textarea")?.value).toBe(html);
    await render(userId, projectId);
    const download = [...host.querySelectorAll("button")].find((b) => b.textContent === "liveDownload");
    expect(download).toBeDefined();
    await act(async () => download?.click());
    expect(url).toHaveBeenCalledTimes(2);
    const downloads = await Promise.all(url.mock.calls.map(([blob]) => checkDownload(blob)));
    expect(hasPendingSession(key)).toBe(true);
    expect(host.querySelector("textarea")).toBeNull();
    expect(guard.current).not.toBeNull();
    return downloads;
  };

  function checkDiscarded() {
    expect(hasPendingSession(key)).toBe(false);
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(current.content).toBe(html);
    expect(api.post.mock.calls.every(([path]) => path.includes("/sync/open?"))).toBe(true);
  }

  return { session, host, guard, local, source, body, recoverDownloads, checkDiscarded };
}

it("recovers offline label edits before and after a peer switches to HTML", async () => {
  const { session, host, local, source, body, recoverDownloads, checkDiscarded } = await openOfflineDraft("labels");
  await act(async () => {
    session.setLabels({
      base: source.slice(0, -body.length),
      source: local,
      colors: [],
    });
  });
  expect(await recoverDownloads()).toEqual([local, local]);
  const discard = [...host.querySelectorAll("button")].find((b) => b.textContent === "liveDiscardLeave");
  await act(async () => discard?.click());
  const dialog = document.querySelector('[role="alertdialog"]');
  expect(dialog).not.toBeNull();
  const confirm = [...(dialog?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "liveDiscardLeave");
  await act(async () => confirm?.click());

  checkDiscarded();
});

it("recovers offline rule edits before and after a peer switches to HTML", async () => {
  const { guard, recoverDownloads, checkDiscarded } = await openOfflineDraft("rule");
  await act(async () => {
    expect(liveEditor.commands.setNodeSelection(0)).toBe(true);
    expect(liveEditor.commands.deleteSelection()).toBe(true);
    expect(liveEditor.state.doc.firstChild?.type.name).toBe("horizontalRule");
  });
  await recoverDownloads();
  await act(async () => guard.current?.discard());

  checkDiscarded();
});

it("recovers offline text edits before and after a peer switches to HTML", async () => {
  const { guard, recoverDownloads, checkDiscarded } = await openOfflineDraft("text");
  await act(async () => {
    liveEditor.commands.insertContentAt(1, "Offline ");
    liveEditor.commands.insertContentAt(liveEditor.state.doc.content.size - 1, "!");
    expect(liveEditor.state.doc.textContent).toMatch(/^Offline .*marked.*!$/);
  });
  await recoverDownloads();
  await act(async () => guard.current?.discard());

  checkDiscarded();
});

it("keeps canonical content and YAML in live and retained offline draft downloads", async () => {
  const { guard, recoverDownloads, checkDiscarded } = await openOfflineDraft("compact");
  await act(async () => {
    liveEditor.commands.insertContentAt(1, "Offline [[task:literal]] ");
  });
  const downloads = await recoverDownloads();
  for (const source of downloads) expect(splitWikiSource(source).body).toContain("Research &amp; ops");
  await act(async () => guard.current?.discard());
  checkDiscarded();
});

function AccessPoll({ scope }: { scope: WikiScope }) {
  useProjectAccess(scope);
  return null;
}

it.each(["manual", "live"])("refreshes label rights without losing the %s editor draft", async (mode) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const scope = {
    projectId: "project",
    workspaceId: "work",
    userId: "access-" + mode,
  };
  const page = {
    id: "p",
    revision: 1,
    title: "Test",
    content: "---\ntags: [A, B]\n---\nBody",
    parentId: null,
    authorId: null,
    deletedAt: null,
    updatedAt: "",
    position: 0,
  };
  const seed = seedDocument("Body");
  const open = {
    page,
    generation: "room",
    vector: seed.vector.toString("base64"),
    update: seed.state.toString("base64"),
  };
  let allowed = true;
  api.get.mockImplementation(async (path) => {
    if (path.includes("/tags/access?")) return { update: allowed, create: allowed, remove: allowed };
    if (path.includes("/access?")) return { canWrite: true };
    return [];
  });
  api.post.mockImplementation(async (path, input) => {
    if (path.includes("/open?")) return open;
    if (input.labels && !allowed) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return { generation: "room", vector: open.vector, peers: [] };
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const guard: { current: LeaveGuard | null } = { current: null };
  const formKey = "label-rights-" + mode;
  const Form = mode === "manual" ? PageForm : LivePageForm;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      check();
    });
  const poll = () =>
    act(async () => {
      await client.refetchQueries({
        queryKey: [...wikiKey(scope), "access"],
      });
    });
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <AccessPoll scope={scope} />
          <Form
            scope={scope}
            page={page}
            formKey={formKey}
            parentId={null}
            guard={guard}
            onCancel={() => {}}
            onLeave={() => {}}
            onSave={() => {}}
          />
        </QueryClientProvider>,
      ),
    );
    await settle(() => expect(host.querySelector(".wiki-label-trigger")).toBeTruthy());
    await act(async () => host.querySelector<HTMLButtonElement>(".wiki-label-trigger")?.click());
    const assigned = document.querySelector<HTMLButtonElement>('[role="option"][aria-label="A"][aria-selected="true"]');
    expect(assigned).toBeTruthy();
    await act(async () => assigned?.click());
    allowed = false;
    let failure: unknown;
    if (mode === "manual") await poll();
    else
      await act(async () => {
        await openedSession?.flush().catch((error: unknown) => {
          failure = error;
        });
      });
    expect(failure instanceof Error).toBe(mode === "live");
    await settle(() => {
      expect(host.querySelector(".wiki-label-editor")).toBeNull();
      expect(host.querySelector(".wiki-labels")?.textContent).toBe("B");
      expect(guard.current).not.toBeNull();
      expect(host.querySelector("textarea")).toBeTruthy();
    });
    allowed = true;
    await poll();
    await settle(() => expect(host.querySelector(".wiki-label-trigger")?.textContent).toContain("B"));
    expect(host.querySelectorAll(".wiki-label-trigger")).toHaveLength(1);
  } finally {
    await act(async () => guard.current?.discard());
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
    openedSession = undefined;
    vi.resetAllMocks();
  }
});
