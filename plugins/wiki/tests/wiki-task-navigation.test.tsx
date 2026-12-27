// @vitest-environment jsdom
/** Keep the task finder tied to a navigation, independently of reader and editor remounts. */
import { act } from "react";
import { expect, it } from "vitest";
import { wikiHref } from "../src/web/lib/navigation.js";
import { deferred } from "./page-materials-fixture.js";
import { apiError, fixturePage, setupWikiNavigation, t, typeInto } from "./wiki-navigation-fixture.js";

it.each(["available", "unavailable"])(
  "keeps article focus after saving with an initially %s task link",
  async (state) => {
    const wiki = setupWikiNavigation("p", "a");
    const content = ':::wiki rich {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t"}}';
    wiki.pages.set("p", [{ ...fixturePage("a", "Overview", 0), content }]);
    const rows = [{ taskId: "t", count: 1, manual: false }];
    wiki.fixture.readRelatedTasks = async () => {
      if (state === "unavailable") throw apiError(503);
      return rows;
    };
    const href = wikiHref("w", "p", "a") + "&task=t";
    history.replaceState(null, "", href);
    const finder = () => wiki.host.querySelector<HTMLElement>(".wiki-task-finder");
    await wiki.render();
    await wiki.until(() => {
      expect(wiki.host.querySelector(".wiki-load-error") !== null).toBe(state === "unavailable");
      expect(finder()?.contains(document.activeElement) ?? false).toBe(state === "available");
    });
    const panel = finder();
    if (panel) await wiki.press(t("close"), panel);
    await wiki.until(() => expect(finder()).toBeNull());

    await wiki.press(t("editPage"));
    const source = () => wiki.host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t("editorSource")}"]`);
    await wiki.until(() => expect(source()?.value).toBe(content));
    const markdown = source();
    if (!markdown) throw new Error("Missing Markdown source");
    await typeInto(markdown, content + "\n\n## Changes");
    const related = deferred<typeof rows>();
    wiki.fixture.readRelatedTasks = () => related.promise;
    await wiki.press(t("save"));
    await wiki.until(() => expect(wiki.host.querySelector(".wiki-document-body h2")?.textContent).toBe("Changes"));
    await act(async () => related.resolve(rows));
    await wiki.until(() => expect(wiki.host.querySelector(".wiki-related-title")?.textContent).toBe("Check routes"));
    expect(location.hash).toBe("#project=p&page=a&task=t");
    expect(document.activeElement).toBe(wiki.host.querySelector("#wiki-page-heading"));
    expect(finder()).toBeNull();

    const task = document.createElement("div");
    task.className = "wiki-task-panel";
    const link = document.createElement("a");
    link.href = href;
    link.textContent = "Find task on Overview";
    task.append(link);
    wiki.host.append(task);
    await wiki.click(link);
    await wiki.until(() => {
      expect(finder()?.contains(document.activeElement)).toBe(true);
      expect(wiki.host.querySelector(".wiki-task-match")).toBeTruthy();
    });
  },
);
