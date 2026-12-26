// @vitest-environment jsdom
/** Verify document link writes, draft recovery and focus in the page panel. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import type { DocumentLink } from "../src/contracts.js";
import { PageDocuments } from "../src/web/components/materials/page-documents.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { deferred, until } from "./page-materials-fixture.js";
import { translate } from "./translate.js";

const scope = { userId: "member", workspaceId: "workspace-1", projectId: "project-1" };
const path = "/projects/project-1/pages/page-1/documents?expectedWorkspaceId=workspace-1";
const unlinkPath = "/projects/project-1/pages/page-1/documents/link%2F1?expectedWorkspaceId=workspace-1";
const guide = { id: "link/1", title: "Operations guide", url: "https://example.test/guide" };
const checklist = { id: "link-2", title: "Launch checklist", url: "/checklist" };

/** Mount the document controls against a synthetic list and deferred writes. */
function fixture(links: DocumentLink[] = []) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const get = vi.fn(async (_path: string) => links);
  const post = vi.fn(async (_path: string, _body: unknown): Promise<void> => {});
  const remove = vi.fn(async (_path: string): Promise<void> => {});
  const api = { get, post, delete: remove };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
    ui: { Button: "button", Input: "input", Spinner: "span" },
    usePluginApi: () => api,
    useT: () => translate("en-US"),
  });
  onTestFinished(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  });
  const render = (canWrite = true, pageId = "page-1") =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <PageDocuments key={pageId} scope={scope} pageId={pageId} canWrite={canWrite} />
        </QueryClientProvider>,
      ),
    );
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const title = () => host.querySelector<HTMLInputElement>('[aria-label="Document name"]')!;
  const url = () => host.querySelector<HTMLInputElement>('[aria-label="Document URL"]')!;
  const alert = () => host.querySelector('[role="alert"]');
  const setLinks = (value: DocumentLink[]) => {
    links = value;
  };
  return { host, get, post, remove, invalidate, render, button, title, url, alert, setLinks };
}

/** Dispatch input through the native setter so React observes the changed value. */
function fill(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("blocks incomplete or invalid input, clears the cancelled draft and restores focus", async () => {
  const view = fixture();
  await view.render();
  const add = view.button("Link a document");
  await until(() => expect(add.disabled).toBe(false));
  expect(view.host.textContent).toContain("No related documents.");
  await act(async () => add.click());
  expect(document.activeElement).toBe(view.title());
  expect(add.getAttribute("aria-expanded")).toBe("true");
  expect(view.button("Link").disabled).toBe(true);

  await act(async () => fill(view.url(), guide.url));
  expect(view.button("Link").disabled).toBe(true);
  await act(async () => {
    fill(view.title(), guide.title);
    fill(view.url(), " ");
  });
  expect(view.button("Link").disabled).toBe(true);
  await act(async () => {
    fill(view.url(), "ftp://example.test/guide");
    view.url().focus();
  });
  await act(async () => view.button("Link").click());
  expect(view.alert()?.textContent).toBe("Enter a name and a valid internal or HTTP(S) URL.");
  expect(view.post).not.toHaveBeenCalled();
  await act(async () => view.button("Cancel").click());
  expect(view.host.querySelector("form")).toBeNull();
  expect(view.alert()).toBeNull();
  expect(document.activeElement).toBe(add);
  await act(async () => add.click());
  expect(view.title().value).toBe("");
  expect(view.url().value).toBe("");
  expect(view.get).toHaveBeenCalledExactlyOnceWith(path);
  expect(view.post).not.toHaveBeenCalled();
  expect(view.remove).not.toHaveBeenCalled();
});

it("links a valid document once while pending, reloads the list and restores focus", async () => {
  const view = fixture([checklist]);
  const write = deferred<void>();
  const read = deferred<DocumentLink[]>();
  view.post.mockReturnValue(write.promise);
  await view.render();
  const add = view.button("Link a document");
  await until(() => expect(add.disabled).toBe(false));
  await act(async () => add.click());
  await act(async () => {
    fill(view.title(), `  ${guide.title}  `);
    fill(view.url(), `  ${guide.url}  `);
  });
  const form = view.button("Link").form;
  if (!form) throw new Error("Missing document form");
  await act(async () => {
    view.button("Link").click();
    form.requestSubmit();
    view.button("Cancel").click();
  });
  expect(view.post).toHaveBeenCalledExactlyOnceWith(path, { title: guide.title, url: guide.url });
  await until(() => {
    expect(view.title().disabled).toBe(true);
    expect(view.url().disabled).toBe(true);
    expect(view.button("Link").disabled).toBe(true);
    expect(view.button("Cancel").disabled).toBe(true);
    expect(view.button("Unlink Launch checklist").disabled).toBe(true);
  });
  await act(async () => {
    view.button("Link").click();
    view.button("Cancel").click();
    view.button("Unlink Launch checklist").click();
    form.requestSubmit();
  });
  expect(view.post).toHaveBeenCalledExactlyOnceWith(path, { title: guide.title, url: guide.url });
  expect(view.remove).not.toHaveBeenCalled();
  expect(view.host.querySelectorAll("a")).toHaveLength(1);

  view.get.mockReturnValueOnce(read.promise);
  await act(async () => write.resolve());
  await until(() => {
    expect(view.get.mock.calls).toEqual([[path], [path]]);
    expect(view.host.querySelector("form")).toBeNull();
    expect(add.disabled).toBe(true);
  });
  await act(async () => add.click());
  expect(view.host.querySelector("form")).toBeNull();
  await act(async () => read.resolve([checklist, guide]));
  await until(() => {
    expect(Array.from(view.host.querySelectorAll("a"), (link) => link.textContent)).toEqual([
      checklist.title,
      guide.title,
    ]);
    expect(view.host.querySelector("form")).toBeNull();
    expect(document.activeElement).toBe(add);
  });
  expect(view.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: wikiKey(scope) });
});

it("keeps focus in another input while the saved document list refreshes", async () => {
  const view = fixture();
  const refresh = deferred<DocumentLink[]>();
  await view.render();
  const add = view.button("Link a document");
  await until(() => expect(add.disabled).toBe(false));
  await act(async () => add.click());
  await act(async () => {
    fill(view.title(), guide.title);
    fill(view.url(), guide.url);
  });
  view.get.mockReturnValueOnce(refresh.promise);
  await act(async () => view.button("Link").click());
  await until(() => expect(view.host.querySelector("form")).toBeNull());
  expect(add.disabled).toBe(true);
  const search = document.createElement("input");
  view.host.append(search);
  search.focus();
  await act(async () => refresh.resolve([guide]));
  await until(() => expect(add.disabled).toBe(false));
  expect(document.activeElement).toBe(search);
});

it("keeps a rejected duplicate draft editable and hides write controls when access changes", async () => {
  const view = fixture([guide]);
  view.post.mockRejectedValueOnce(Object.assign(new Error("Fixture conflict"), { status: 409 }));
  await view.render();
  const add = view.button("Link a document");
  await until(() => expect(add.disabled).toBe(false));
  await act(async () => add.click());
  await act(async () => {
    fill(view.title(), "Duplicate guide");
    fill(view.url(), guide.url);
  });
  await act(async () => view.button("Link").click());
  await until(() =>
    expect(view.alert()?.textContent).toBe("This URL is already linked or the 100-document limit has been reached."),
  );
  expect(view.title().value).toBe("Duplicate guide");
  expect(view.url().value).toBe(guide.url);
  expect(view.button("Link").disabled).toBe(false);
  expect(view.get).toHaveBeenCalledExactlyOnceWith(path);
  expect(view.post).toHaveBeenCalledExactlyOnceWith(path, { title: "Duplicate guide", url: guide.url });

  await view.render(false);
  expect(view.host.querySelector("form")).toBeNull();
  expect(view.host.querySelector('button[aria-label="Link a document"]')).toBeNull();
  expect(view.host.querySelector('button[aria-label="Unlink Operations guide"]')).toBeNull();
  expect(view.host.querySelector("a")?.getAttribute("href")).toBe(guide.url);
  expect(view.remove).not.toHaveBeenCalled();
});

it("keeps the original page locked across remount until its unlink and refresh settle", async () => {
  const view = fixture([guide]);
  const unlink = deferred<void>();
  const refresh = deferred<DocumentLink[]>();
  view.remove.mockReturnValue(unlink.promise);
  await view.render();
  await until(() => expect(view.button("Unlink Operations guide")).not.toBeNull());
  await act(async () => view.button("Unlink Operations guide").click());
  expect(view.remove).toHaveBeenCalledExactlyOnceWith(unlinkPath);

  await view.render(true, "page-2");
  await until(() => expect(view.button("Link a document").disabled).toBe(false));
  await view.render();
  await until(() => expect(view.button("Unlink Operations guide")).not.toBeNull());
  expect(view.get.mock.calls).toEqual([[path], [path.replace("page-1", "page-2")], [path]]);
  const add = view.button("Link a document");
  await act(async () => {
    view.button("Unlink Operations guide").click();
    add.click();
  });
  expect(view.remove).toHaveBeenCalledExactlyOnceWith(unlinkPath);
  expect(view.host.querySelector("form")).toBeNull();
  expect(add.disabled).toBe(true);

  view.get.mockReturnValueOnce(refresh.promise);
  await act(async () => unlink.resolve());
  await until(() => expect(view.get).toHaveBeenCalledTimes(4));
  expect(add.disabled).toBe(true);
  await act(async () => refresh.resolve([]));
  await until(() => expect(add.disabled).toBe(false));
  expect(view.host.querySelector("a")).toBeNull();
  await act(async () => add.click());
  expect(document.activeElement).toBe(view.title());
});

it("keeps the row after a failed removal, then reloads it away after one pending retry", async () => {
  const view = fixture([guide, checklist]);
  const failure = deferred<void>();
  const retry = deferred<void>();
  view.remove.mockReturnValueOnce(failure.promise);
  view.remove.mockReturnValueOnce(retry.promise);
  await view.render();
  await until(() => expect(view.host.querySelectorAll("a")).toHaveLength(2));
  const unlinkGuide = view.button("Unlink Operations guide");
  const unlinkChecklist = view.button("Unlink Launch checklist");
  const add = view.button("Link a document");
  unlinkGuide.focus();
  await act(async () => unlinkGuide.click());
  await until(() => expect(unlinkGuide.disabled).toBe(true));
  // Chrome blurs a focused button when it becomes disabled. jsdom leaves focus in place.
  unlinkGuide.blur();
  await act(async () => add.click());
  expect(view.host.querySelector("form")).toBeNull();
  expect(add.disabled).toBe(true);
  expect(view.invalidate).not.toHaveBeenCalled();
  await act(async () => failure.reject(Object.assign(new Error("Fixture unavailable"), { status: 503 })));
  await until(() => expect(view.alert()?.textContent).toBe("Wiki could not complete this action."));
  expect(add.disabled).toBe(false);
  expect(document.activeElement).toBe(unlinkGuide);
  expect(view.host.querySelectorAll("a")).toHaveLength(2);
  expect(view.get).toHaveBeenCalledExactlyOnceWith(path);

  await act(async () => {
    unlinkGuide.click();
    add.click();
  });
  expect(view.host.querySelector("form")).toBeNull();
  await until(() => {
    expect(unlinkGuide.disabled).toBe(true);
    expect(unlinkChecklist.disabled).toBe(true);
    expect(add.disabled).toBe(true);
  });
  await act(async () => {
    unlinkGuide.click();
    unlinkChecklist.click();
    add.click();
  });
  expect(view.host.querySelector("form")).toBeNull();
  expect(view.remove.mock.calls).toEqual([[unlinkPath], [unlinkPath]]);

  unlinkGuide.blur();
  view.setLinks([checklist]);
  await act(async () => retry.resolve());
  await until(() => {
    expect(view.host.querySelectorAll("a")).toHaveLength(1);
    expect(view.host.querySelector("a")?.textContent).toBe(checklist.title);
    expect(view.alert()).toBeNull();
    expect(unlinkChecklist.disabled).toBe(false);
    expect(document.activeElement).toBe(view.host.querySelector("h3"));
  });
  expect(view.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: wikiKey(scope) });
  expect(view.get.mock.calls).toEqual([[path], [path]]);
  expect(view.post).not.toHaveBeenCalled();
  await act(async () => add.click());
  expect(document.activeElement).toBe(view.title());
  await act(async () => {
    fill(view.title(), guide.title);
    fill(view.url(), guide.url);
  });
  view.setLinks([checklist, guide]);
  await act(async () => view.button("Link").click());
  await until(() => expect(view.host.querySelectorAll("a")).toHaveLength(2));
  expect(view.post).toHaveBeenCalledExactlyOnceWith(path, { title: guide.title, url: guide.url });
  expect(view.invalidate).toHaveBeenCalledTimes(2);
});
