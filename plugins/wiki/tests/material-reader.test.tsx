// @vitest-environment jsdom
import {
  api,
  button,
  click,
  client,
  file,
  host,
  initial,
  inlineFileMarkdown,
  root,
  scope,
  state,
  until,
} from "./material-history-fixture.js";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { stubDomMethods } from "./stub-dom-methods.js";
import { WikiReaderLayoutContext } from "../src/web/components/workspace/wiki-layout.js";
import { WikiLocation } from "../src/web/lib/navigation.js";
import { WikiEntityProvider } from "../src/web/components/editor/entities/context.js";
import { translations } from "../src/web/translations.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { WikiDocument } from "../src/web/components/reader/wiki-document.js";
import { translate } from "./translate.js";

async function renderDocument(canWrite = false, compact = false, hash: string | null = null) {
  if (!Element.prototype.getAnimations) stubDomMethods(Element.prototype, { getAnimations: () => [] });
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
                  page={state.page}
                  pages={[state.page]}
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
  state.files = [{ ...file, filename: "updated.txt" }];
  state.page = { ...state.page, revision: 3 };
  await renderDocument();
  await until(() => host.textContent.includes("updated.txt"));
  expect(host.textContent).not.toContain(file.filename);
  expect(host.textContent).toContain("Remote link");
  await until(() => host.textContent.includes("Check changes"));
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
  expect(button(translate(state.locale)("editPage"))).toBeUndefined();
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
  state.locale = "ru-RU";
  state.page = { ...initial, content: "" };
  await renderDocument(true);
  const nav = host.querySelector("nav");
  const t = translate(state.locale);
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
  state.page = { ...state.page, content: inlineFileMarkdown };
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
  state.files = [];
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
  state.authorImage = "//external.test/visitor.png";
  await renderDocument();
  expect(host.querySelector(".wiki-author-avatar img")).toBeNull();
  expect(host.querySelector(".wiki-author-avatar")?.textContent).toBe("R");
  state.authorImage = "/avatar/member.png";
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    });
  });
  await until(() => !!host.querySelector(".wiki-author-avatar img"));
  expect(host.querySelector<HTMLImageElement>(".wiki-author-avatar img")?.src).toBe(
    location.origin + state.authorImage,
  );
});

it("uses confirmed material counts in both TOCs and opens a closed section before heading focus", async () => {
  const scroll = vi.fn();
  stubDomMethods(HTMLElement.prototype, { scrollIntoView: scroll });
  await renderDocument();
  await until(() => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1");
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
  state.files = [];
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "assets", state.page.id],
    });
  });
  await until(() => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "0");
  expect(host.querySelector(".wiki-toc")?.textContent).not.toContain("Attachments");
  expect(host.querySelector(".wiki-toc")?.textContent).toContain("Materials");
});
it("switches compact reader tabs without unmounting content and opens material TOC destinations", async () => {
  stubDomMethods(HTMLElement.prototype, { scrollIntoView: vi.fn() });
  await renderDocument(false, true);
  await until(() => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1");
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
  state.page = { ...state.page, id: "other" };
  await renderDocument(false, true);
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Page");
  await renderDocument(false, false);
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.querySelector<HTMLElement>(".wiki-materials")?.hidden).toBe(false);
});
it.each([false, true])("offers attachment upload in the reader only to writers (canWrite=%s)", async (writable) => {
  await renderDocument(writable, true);
  await until(() => host.querySelector('[data-material-kind="attachments"] .wiki-material-count')?.textContent === "1");
  const assets = host.querySelector('[data-material-kind="attachments"]');
  const attach = translate(state.locale)("attach");
  expect(Boolean(assets?.querySelector(`button[aria-label="${attach}"]`))).toBe(writable);
  expect(Boolean(assets?.querySelector('input[type="file"]'))).toBe(writable);
  expect(assets?.textContent).not.toContain(translate(state.locale)("insertAttachment"));
});
