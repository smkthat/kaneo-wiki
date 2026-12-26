// @vitest-environment jsdom
/** Verify visible Wiki state and cache updates when permissions change. */
import { stubDomMethods } from "./stub-dom-methods.js";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi, onTestFinished } from "vitest";
import { WikiWorkspacePage } from "../src/web/components/workspace/wiki-page.js";
import { WikiTaskPanel } from "../src/web/components/materials/task-panel.js";
import { useMaterialRevision } from "../src/web/hooks/use-material-revision.js";
import type { WikiScope } from "../src/web/lib/wiki-data.js";
import { translate } from "./translate.js";

vi.mock("../src/web/components/cards/settings.js", () => ({
  CardSettings: ({ labelDirectory }: { labelDirectory: ReactNode }) => labelDirectory,
}));
vi.mock("../src/web/components/reader/wiki-document.js", () => ({
  WikiDocument: ({ scope, page }: { scope: WikiScope; page: { id: string; title: string; revision: number } }) => {
    useMaterialRevision(scope, page);
    return <h1>{page.title}</h1>;
  },
}));
vi.mock("../src/web/components/live/live-page-form.js", () => ({
  LivePageForm: () => null,
}));
vi.mock("../src/web/components/editor/page-form.js", () => ({
  hasDraft: () => false,
  PageForm: () => null,
}));

function setup(get: (path: string) => Promise<unknown>, put = vi.fn()) {
  const api = { get, put };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
      Button: "button",
      Skeleton: "span",
      Spinner: "span",
      Input: "input",
      Separator: "hr",
    },
    useCurrentUser: () => ({ id: "u" }),
    useT: () => translate("en-US"),
    useOpenTask: () => vi.fn(),
    useKaneoApi: () => api,
    usePluginApi: () => api,
  });
  stubDomMethods(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  history.replaceState(null, "", "/dashboard/workspace/w/plugin/wiki/docs#project=p&page=a&cards=task");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5));
      });
      check();
    });
  return { client, host, root, settle };
}

it("updates open label views after another writer detaches a label and hides them after a denied article poll", async () => {
  let member = true,
    attached = true,
    revision = 1;
  const project = { id: "p", workspaceId: "w", name: "Team", slug: "team" };
  const article = () => ({
    id: "a",
    title: "Handbook",
    parentId: null,
    revision,
  });
  const get = vi.fn(async (path: string) => {
    const url = new URL(path, "https://example.test");
    if (url.pathname === "/project") return member ? [project] : [];
    if (!member) throw Object.assign(new Error("Forbidden"), { status: 403 });
    switch (url.pathname) {
      case "/projects/p/access":
        return { canWrite: true, canRestore: true };
      case "/projects/p/tags/access":
        return { create: true, update: true, remove: true };
      case "/projects/p/pages/a":
        return article();
      case "/projects/p/tags":
        return [
          {
            id: "x",
            name: "Payroll",
            color: "#78716c",
            version: 1,
            count: Number(attached),
          },
        ];
      case "/projects/p/pages":
        return url.searchParams.get("tags") && !attached ? [] : [article()];
      case "/projects/p/tasks/t/related-pages":
        return {
          items: [{ ...article(), count: 1, manual: false }],
          next: null,
        };
      case "/projects/p/card-defaults":
        return {};
      default:
        return [];
    }
  });
  const { client, host, root, settle } = setup(get);
  // The host keeps a successful panel query indefinitely between task openings.
  client.setQueryData(["wiki", "u", "w", "p", "task-pages", "t"], {
    pages: [
      {
        items: [{ ...article(), title: "Stale title", manual: true, count: 1 }],
        next: null,
      },
    ],
    pageParams: [null],
  });
  const poll = async () => {
    await act(async () => {
      await client.refetchQueries({
        queryKey: ["wiki", "u", "w", "p", "page", "a"],
      });
    });
  };
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiWorkspacePage workspaceId="w" />
          <WikiTaskPanel workspaceId="w" projectId="p" taskId="t" />
        </QueryClientProvider>,
      ),
    );
    await settle(() => expect(host.querySelector('[aria-label="Pages with Payroll (1)"]')).toBeTruthy());
    await act(async () => host.querySelector<HTMLInputElement>('[name="wiki-search"]')?.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".wiki-label-options button")?.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Pages with Payroll (1)"]')?.click());
    await settle(() => {
      expect(host.querySelector("dialog a")?.textContent).toBe("Handbook");
      expect(host.querySelector(".wiki-task-panel .wiki-linked-page")?.textContent).toBe("Handbook");
      expect(host.querySelector(".wiki-search-result")?.textContent).toBe("Handbook");
    });
    attached = false;
    revision++;
    await poll();
    await settle(() => {
      expect(host.querySelector("dialog a")).toBeNull();
      expect(host.querySelector(".wiki-search-result")).toBeNull();
      expect(host.querySelector('[aria-label="Pages with Payroll (0)"]')).toBeTruthy();
    });
    member = false;
    await poll();
    await settle(() => {
      expect(host.textContent).not.toContain("Handbook");
      expect(host.textContent).not.toContain("Payroll");
      expect(host.querySelector(".wiki-label-directory")).toBeNull();
    });
    member = true;
    await act(async () => {
      await client.refetchQueries({
        queryKey: ["wiki", "u", "w", "p", "access"],
      });
    });
    await settle(() => expect(host.querySelector('[aria-label="Pages with Payroll (0)"]')).toBeTruthy());
    await settle(() => expect(host.querySelector(".wiki-document h1")?.textContent).toBe("Handbook"));
    const originalUrl = location.href;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    member = false;
    await act(async () => {
      await client.refetchQueries({ queryKey: ["wiki", "u", "w", "projects"] });
    });
    await settle(() => expect(host.querySelector(".wiki-document h1")).toBeNull());
    member = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await settle(() => expect(host.querySelector(".wiki-document h1")?.textContent).toBe("Handbook"));
    expect(location.href).toBe(originalUrl);
    const urls = get.mock.calls.map(([path]) => new URL(path, "https://example.test"));
    for (const endpoint of ["/projects/p/pages", "/projects/p/pages/a", "/projects/p/access"]) {
      const reads = urls.filter((url) => url.pathname === endpoint);
      expect(reads.length).toBeGreaterThan(0);
      for (const url of reads) expect(url.searchParams.getAll("expectedWorkspaceId")).toEqual(["w"]);
    }
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("refreshes open directory controls on project access, revisions and a forbidden edit", async () => {
  let allowed = true,
    revision = 1;
  const tag = { id: "x", name: "Ops", count: 1, color: "#78716c", version: 1 };
  const get = vi.fn(async (path: string) => {
    switch (path.split("?", 1)[0] ?? path) {
      case "/project":
        return [{ id: "p", workspaceId: "w", name: "Team", slug: "team" }];
      case "/projects/p/access":
        return { canWrite: true };
      case "/projects/p/tags/access":
        return { create: allowed, update: allowed, remove: allowed };
      case "/projects/p/tags":
        return [tag];
      case "/projects/p/tags/x/impact":
        return { tag, count: 1, confirmation: "edit" };
      case "/projects/p/pages/a":
        return { id: "a", title: "Handbook", revision, parentId: null };
      default:
        return [];
    }
  });
  const put = vi.fn().mockRejectedValue(Object.assign(new Error("denied"), { status: 403 }));
  const { root, client, host, settle } = setup(get, put);
  const edit = () => host.querySelector<HTMLButtonElement>('[aria-label="Edit Ops"]');
  const poll = (...key: string[]) =>
    act(async () => {
      await client.refetchQueries({
        queryKey: ["wiki", "u", "w", "p", ...key],
      });
    });
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiWorkspacePage workspaceId="w" />
        </QueryClientProvider>,
      ),
    );
    await settle(() => expect(edit()).toBeTruthy());
    await act(async () => edit()?.click());
    await settle(() => expect(host.querySelector("dialog input")).toBeTruthy());
    allowed = false;
    get.mockClear();
    await act(async () =>
      [...host.querySelectorAll<HTMLButtonElement>("dialog button")].find((b) => b.textContent === "Save")?.click(),
    );
    await settle(() => {
      expect(put).toHaveBeenCalledOnce();
      expect(edit()).toBeNull();
      expect(host.querySelector("dialog input")).toBeNull();
    });
    expect(get.mock.calls.filter(([path]) => path.includes("/tags/access?"))).toHaveLength(1);
    expect(get.mock.calls.filter(([path]) => path.startsWith("/projects/p/access?"))).toHaveLength(0);
    allowed = true;
    await poll("access");
    await settle(() => expect(edit()).toBeTruthy());
    allowed = false;
    revision++;
    await poll("page", "a");
    await settle(() => expect(edit()).toBeNull());
    expect(host.querySelector(".wiki-document h1")?.textContent).toBe("Handbook");
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("skips label access requests when only a page reader is open", async () => {
  const get = vi.fn(async (path: string) => {
    switch (path.split("?", 1)[0] ?? path) {
      case "/project":
        return [{ id: "p", workspaceId: "w", name: "Team", slug: "team" }];
      case "/projects/p/access":
        return { canWrite: false };
      case "/projects/p/pages/a":
        return { id: "a", title: "Handbook", revision: 1, parentId: null };
      default:
        return [];
    }
  });
  const { root, client, host, settle } = setup(get);
  history.replaceState(null, "", "/dashboard/workspace/w/plugin/wiki/docs#project=p&page=a");
  try {
    client.setQueryData(["wiki", "u", "w", "p", "labelAccess"], {
      update: true,
    });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiWorkspacePage workspaceId="w" />
        </QueryClientProvider>,
      ),
    );
    await settle(() => expect(host.querySelector(".wiki-document h1")?.textContent).toBe("Handbook"));
    await act(async () => {
      await client.refetchQueries({
        queryKey: ["wiki", "u", "w", "p", "access"],
      });
    });
    expect(get.mock.calls.filter(([path]) => path.includes("/tags/access?"))).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps all filters through a cached directory and a failed refresh, then removes only a deleted label", async () => {
  const labels = ["A", "B"].map((name) => ({
    id: name,
    name,
    color: "#78716c",
    version: 1,
    count: 1,
  }));
  const page = { id: "a", title: "Handbook", revision: 1, parentId: null };
  const access = { canWrite: false };
  const searches: URLSearchParams[] = [];
  let readLabels = async () => labels;
  const get = async (path: string) => {
    const url = new URL(path, "https://example.test");
    switch (url.pathname) {
      case "/project":
        return [{ id: "p", workspaceId: "w", name: "Team", slug: "team" }];
      case "/projects/p/access":
        return access;
      case "/projects/p/tags":
        return readLabels();
      case "/projects/p/pages/a":
        return page;
      case "/projects/p/pages":
        if (url.searchParams.has("tags")) searches.push(url.searchParams);
        return url.searchParams.get("tags")?.includes("A") ? [] : [page];
      default:
        return [];
    }
  };
  const { client, host, root, settle } = setup(get);
  const key = ["wiki", "u", "w", "p"];
  const input = () => host.querySelector<HTMLInputElement>('[name="wiki-search"]');
  try {
    history.replaceState(null, "", "/dashboard/workspace/w/plugin/wiki/docs#project=p&page=a");
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <WikiWorkspacePage workspaceId="w" />
        </QueryClientProvider>,
      ),
    );
    await settle(() => expect(input()).toBeTruthy());
    const search = input();
    if (!search) throw new Error("Missing Wiki search field");
    await act(async () => search.click());
    for (const tag of labels) {
      const choice = () =>
        [...host.querySelectorAll<HTMLButtonElement>(".wiki-label-options button")].find(
          (el) => el.textContent === tag.name,
        );
      await settle(() => expect(choice()).toBeTruthy());
      await act(async () => choice()?.click());
    }
    const matchAll = [...host.querySelectorAll<HTMLButtonElement>(".wiki-label-search [aria-pressed]")].find(
      (mode) => mode.textContent === translate("en-US")("labelAll"),
    );
    if (!matchAll) throw new Error("Missing match-all label filter");
    await act(async () => {
      matchAll.click();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "Hand");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 240));
    });
    const last = () => searches.at(-1);
    await settle(() => {
      expect(last()?.get("q")).toBe("Hand");
      expect(last()?.get("match")).toBe("all");
      expect(last()?.get("tags")).toBe("A,B");
    });

    // Restore access with a partial cache while the new directory read is pending.
    await act(async () => client.setQueryData([...key, "access"], null));
    await settle(() => expect(input()).toBeNull());
    let failRead: (error: Error) => void;
    readLabels = () =>
      new Promise((_resolve, reject) => {
        failRead = reject;
      });
    await act(async () => {
      client.setQueryData([...key, "labels"], labels.slice(1));
      client.setQueryData([...key, "access"], access);
    });
    await settle(() => {
      expect(input()?.value).toBe("Hand");
      expect(client.isFetching({ queryKey: [...key, "labels"] })).toBe(1);
    });
    await act(async () => failRead(new Error("Directory temporarily unavailable")));
    await settle(() => expect(client.getQueryState([...key, "labels"])?.status).toBe("error"));
    expect(last()?.get("tags")).toBe("A,B");
    expect(host.querySelector(".wiki-label-search [aria-pressed=true]")?.textContent).toBe("All");

    readLabels = async () => labels.slice(1);
    await act(async () => {
      await client.refetchQueries({ queryKey: [...key, "labels"] });
    });
    await settle(() => {
      expect(last()?.get("tags")).toBe("B");
      expect(last()?.get("q")).toBe("Hand");
      expect(host.querySelector(".wiki-search-result")?.textContent).toBe("Handbook");
    });
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});

async function renderEmptyProject(count: number) {
  const projects = Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    workspaceId: "w",
    name: `Team ${index}`,
    slug: `team-${index}`,
  }));
  const get = vi.fn(async (path: string) => {
    const url = new URL(path, "https://example.test");
    if (url.pathname === "/project") return projects;
    if (url.pathname.endsWith("/access")) return { canWrite: false, canRestore: false };
    return [];
  });
  const { client, host, root, settle } = setup(get);
  history.replaceState(null, "", "/dashboard/workspace/w/plugin/wiki/docs#project=unavailable");
  onTestFinished(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <WikiWorkspacePage workspaceId="w" />
      </QueryClientProvider>,
    ),
  );
  await settle(() => expect(host.querySelector(".wiki-empty-document")).toBeTruthy());
  const picker = host.querySelector<HTMLButtonElement>(".wiki-empty-document .wiki-project-picker");
  return { host, picker, settle };
}

it("only shows the sidebar picker without accessible projects", async () => {
  const { host, picker } = await renderEmptyProject(0);
  expect(picker).toBeNull();
  expect(host.querySelectorAll(".wiki-project-picker")).toHaveLength(1);
});

it.each([1, 2])(
  "offers the shared project picker inside the empty content for %i accessible projects",
  async (count) => {
    const { host, picker, settle } = await renderEmptyProject(count);
    expect(host.querySelectorAll(".wiki-project-picker")).toHaveLength(2);
    if (!picker) throw new Error("Missing picker");
    expect(picker.textContent).toContain("Select a project");
    await act(async () => picker.click());
    await settle(() => expect(document.querySelectorAll(".wiki-project-item").length).toBe(count + 1));
    const choice = Array.from(document.querySelectorAll<HTMLElement>(".wiki-project-item")).find((item) =>
      item.textContent?.includes("Team 0"),
    );
    if (!choice) throw new Error("Missing project option");
    await act(async () => choice.click());
    await settle(() => expect(location.hash).toContain("project=p0"));
    expect(host.querySelector(".wiki-sidebar .wiki-project-picker")?.textContent).toContain("Team 0");
  },
);
