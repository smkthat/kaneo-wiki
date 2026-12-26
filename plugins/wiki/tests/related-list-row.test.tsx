// @vitest-environment jsdom
/** Exercise related row actions and document metadata as access changes. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { DocumentLink } from "../src/contracts.js";
import { PageDocuments } from "../src/web/components/materials/page-documents.js";
import { RelatedListRow } from "../src/web/components/materials/related-list-row.js";
import { translate } from "./translate.js";

it("keeps independent controls and omits unused leading columns", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"),
    root = createRoot(host);
  const open = vi.fn(),
    unlink = vi.fn();
  try {
    await act(async () =>
      root.render(
        <ul>
          <RelatedListRow
            title={
              <button type="button" onClick={open}>
                Full task title
              </button>
            }
            actions={
              <button type="button" onClick={unlink}>
                Unlink
              </button>
            }
          />
        </ul>,
      ),
    );
    expect(host.querySelector(".wiki-related-leading")).toBeNull();
    expect(host.querySelector(".wiki-related-progress")).toBeNull();
    await act(async () => host.querySelectorAll("button")[1]?.click());
    expect(unlink).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(host.querySelector(".wiki-related-row .wiki-related-extra")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows target update date without list labels and removes stale metadata after access changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const scope = {
    userId: "user",
    workspaceId: "workspace",
    projectId: "project",
  };
  let links: DocumentLink[] = [
    {
      id: "link",
      title: "Custom title",
      url: "/dashboard/wiki?project=target&page=page",
      target: {
        projectId: "target",
        pageId: "page",
        updatedAt: "2026-12-02T12:00:00Z",
        labels: [
          { id: "label", name: "Employee guide", color: "blue" },
          { id: "other", name: "Onboarding", color: "#ff0000" },
        ],
      },
    },
  ];
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const api = { get: vi.fn(async () => links) };
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button", Spinner: "span" },
    usePluginApi: () => api,
    useT: () => translate("en-US"),
  });
  const host = document.createElement("div"),
    root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <PageDocuments scope={scope} pageId="source" canWrite={false} />
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(host.querySelector(".wiki-related-title")?.textContent).toBe("Custom title");
    expect(host.querySelector(".wiki-related-leading")).toBeNull();
    expect(host.querySelector(".wiki-related-row svg")).toBeNull();
    expect(host.querySelectorAll(".wiki-label-chip")).toHaveLength(0);
    expect(host.querySelector("time")?.dateTime).toBe("2026-12-02T12:00:00Z");
    expect(host.querySelector("time")?.textContent).toContain("Page last updated:");
    const previous = links[0];
    if (!previous?.target) throw new Error("Missing fixture target");
    links = [
      {
        ...previous,
        target: { ...previous.target, updatedAt: "2026-12-04T12:00:00Z" },
      },
    ];
    await act(async () => {
      await client.invalidateQueries();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(host.querySelector("time")?.dateTime).toBe("2026-12-04T12:00:00Z");
    links = [{ id: "link", title: "Custom title", url: "https://example.com/guide" }];
    await act(async () => {
      await client.invalidateQueries();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(host.querySelector("time")).toBeNull();
    expect(host.querySelectorAll(".wiki-label-chip")).toHaveLength(0);
    expect(host.querySelector("a")?.getAttribute("rel")).toBe("noopener noreferrer");
  } finally {
    await act(async () => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});
