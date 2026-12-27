// @vitest-environment jsdom
/** Exercise history selection, confirmation and refresh through the reader. */
import {
  api,
  button,
  click,
  client,
  file,
  initial,
  key,
  render,
  root,
  scope,
  state,
  until,
} from "./material-history-fixture.js";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { translations } from "../src/web/translations.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { translate } from "./translate.js";

it("changes the language of an open comparison without changing the selected version", async () => {
  await render();
  await click("Revision 1");
  await click("Compare");
  state.locale = "ru-RU";
  await render();
  const t = translate(state.locale);
  expect(button(t("comparisonCompare"))?.getAttribute("aria-pressed")).toBe("true");
  expect(button(t("comparisonSwap"))).toBeDefined();
  expect(button(t("restoreRevision"))).toBeDefined();
  expect(document.querySelector(".wiki-history-entry[aria-current]")?.textContent).toContain(
    t("revision", { number: 1 }),
  );
  expect(document.querySelector(".wiki-history-entry time")?.textContent).toBe(
    new Intl.DateTimeFormat(state.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(initial.updatedAt)),
  );
  expect(document.body.textContent).toContain(file.filename);
  expect(document.body.textContent).toContain(initial.title);
  expect(api.post).not.toHaveBeenCalled();
});

it("uses historical file membership and invalidates confirmation on refetch", async () => {
  await render();
  await click("Revision 1");
  await click("note.txt");
  expect(api.get).toHaveBeenCalledWith("/projects/p/pages/one/assets/f/download?revision=1");
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  state.page = { ...initial, revision: 3 };
  await act(async () => {
    await client.invalidateQueries({ queryKey: wikiKey(scope) });
  });
  await until(() => !button("Confirm"));
  expect(document.body.textContent).toContain(translations["en-US"].restoreConflict);
  expect(api.post).not.toHaveBeenCalled();
  await click("Show the latest saved revision");
  await until(() => button("Revision 3")?.getAttribute("aria-current") === "true");
  expect(button("Restore this revision")).toBeUndefined();
  await click("Revision 1");
  expect(button("Confirm")).toBeUndefined();
  await click("Restore this revision");
  await click("Dismiss");
  expect(button("Confirm")).toBeUndefined();
});

it("invalidates confirmation when history advances before the selected page refreshes", async () => {
  await render();
  await click("Compare");
  await click("Swap revisions");
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  state.page = { ...initial, revision: 3 };
  await act(async () => {
    await client.invalidateQueries({ queryKey: [...wikiKey(scope), "revisions", initial.id] });
  });
  await until(() => !button("Confirm"));
  expect(client.getQueryData(key)).toEqual(initial);
  expect(button("Restore this revision")?.disabled).toBe(true);
  expect(document.body.textContent).toContain(translations["en-US"].restoreConflict);
  await click("Show the latest saved revision");
  await until(() => button("Revision 3")?.getAttribute("aria-current") === "true");
  expect(button("Compare")?.getAttribute("aria-pressed")).toBe("false");
  expect(api.post).not.toHaveBeenCalled();
});

it("drops a pending confirmation when restore access is revoked", async () => {
  await render();
  await click("Revision 1");
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  state.canRestore = false;
  await render();
  expect(button("Confirm")).toBeUndefined();
  expect(button("Restore this revision")).toBeUndefined();
  state.canRestore = true;
  await render();
  expect(button("Confirm")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

it("handles an empty history and an unavailable selection after refetch", async () => {
  api.get.mockResolvedValueOnce([]);
  await render();
  await until(() => Boolean(document.body.textContent?.includes(translations["en-US"].historyEmpty)));
  expect(button("Compare")).toBeUndefined();
  const queryKey = [...wikiKey(scope), "revisions", initial.id];
  await act(async () => client.invalidateQueries({ queryKey }));
  await click("Revision 1");
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  api.get.mockResolvedValueOnce([{ ...initial, authorId: null, createdAt: initial.updatedAt }]);
  await act(async () => client.invalidateQueries({ queryKey }));
  await until(() => !button("Confirm"));
  expect(document.body.textContent).toContain(translations["en-US"].comparisonChoose);
  expect(button("Revision 2")?.textContent).toContain(translations["en-US"].comparisonImported);
  expect(api.post).not.toHaveBeenCalled();
});

it("returns focus on Escape and retries a denied restore against the reviewed head", async ({ onTestFinished }) => {
  const controls = await import("../src/web/components/panel-controls.js");
  const actual = await vi.importActual<typeof controls>("../src/web/components/panel-controls.js");
  const confirm = vi.spyOn(controls, "WikiConfirm").mockImplementation(actual.WikiConfirm);
  onTestFinished(() => confirm.mockRestore());
  const restored = { ...initial, revision: 3, title: "Recovered draft" };
  api.post
    .mockRejectedValueOnce(Object.assign(new Error("Denied"), { status: 403 }))
    .mockImplementationOnce(async () => {
      state.page = restored;
      return restored;
    });
  await render();
  await click("Revision 1");
  const trigger = button("Restore this revision");
  trigger?.focus();
  await click("Restore this revision");
  await until(() => document.activeElement === button("Cancel") && Boolean(button("Cancel")));
  await act(async () => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await until(() => document.activeElement === trigger);
  expect(api.post).not.toHaveBeenCalled();
  await click("Restore this revision");
  const submit = () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
      (element) => element.textContent === "Restore this revision",
    );
  await until(() => Boolean(submit()));
  await act(async () => submit()?.click());
  await until(
    () =>
      document.querySelector('[role="alertdialog"] [role="alert"]')?.textContent === translations["en-US"].saveError,
  );
  expect(client.getQueryData(key)).toEqual(initial);
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(async () => submit()?.click());
  await until(() => Boolean(button("Revision 3")));
  expect(client.getQueryData(key)).toEqual(restored);
  expect(api.post.mock.calls).toEqual(
    Array(2).fill(["/projects/p/pages/one/revisions/1/restore?expectedWorkspaceId=w", { expectedRevision: 2 }]),
  );
});

/** Find the recovery option by its visible label and fail if it is unavailable. */
async function selectChoice(label: string) {
  const input = [...document.querySelectorAll("label")].find((el) => el.textContent === label)?.querySelector("input");
  if (!input) throw new Error(`Missing recovery option: ${label}`);
  await act(async () => input.click());
}

it("keeps historical labels visible to readers without interactive recovery choices", async () => {
  state.missingTags = true;
  state.canRestore = false;
  await render();
  await click("Revision 1");
  expect(document.querySelector(".wiki-labels")?.textContent).toContain("Archived");
  expect(document.body.textContent).toContain(translations["en-US"].labelMissingReadOnly);
  expect(document.querySelector('input[type="radio"]:enabled')).toBeNull();
  expect(button("Restore this revision")).toBeUndefined();
  await click("Compare");
  expect(document.querySelector('[data-side="after"]')?.textContent).toContain("Archived");
  expect(document.querySelector('input[type="radio"]:enabled')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it("clears the decision and confirmation when restore access is lost with a deleted label selected", async () => {
  state.missingTags = true;
  await render();
  await click("Revision 1");
  await selectChoice(translations["en-US"].labelRecreate);
  await click("Restore this revision");
  await until(() => Boolean(button("Confirm")));
  state.canRestore = false;
  await render();
  expect(button("Confirm")).toBeUndefined();
  expect(button("Restore this revision")).toBeUndefined();
  expect(document.querySelector('input[type="radio"]:enabled')).toBeNull();
  expect(document.querySelector(".wiki-labels")?.textContent).toContain("Archived");
  state.canRestore = true;
  await render();
  expect(document.querySelector('input[type="radio"]:checked')).toBeNull();
  await click("Restore this revision");
  expect(button("Confirm")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

it.each([
  ["wiki_tag_name_taken", true],
  ["wiki_tag_restore_choice", false],
] as const)("lets the reviewer change the recovery choice after %s", async (message, nameTaken) => {
  state.missingTags = true;
  api.post
    .mockRejectedValueOnce(Object.assign(new Error(message), { status: 409 }))
    .mockResolvedValueOnce({ ...initial, revision: 3 });
  await render();
  await click("Revision 1");
  await click("Restore this revision");
  expect(button("Confirm")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
  await selectChoice(translations["en-US"].labelRecreate);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => !button("Confirm"));
  expect(document.body.textContent).not.toContain(translations["en-US"].restoreConflict);
  expect(document.body.textContent?.includes("already in use")).toBe(nameTaken);
  expect(document.querySelector('input[name="wiki-label-recovery"]:checked')).toBeNull();
  await selectChoice(translations["en-US"].labelOmit);
  await click("Restore this revision");
  await click("Confirm");
  expect(api.post.mock.calls.map(([, body]) => body)).toEqual([
    { expectedRevision: 2, deletedTags: "recreate" },
    { expectedRevision: 2, deletedTags: "omit" },
  ]);
});

it("requires a fresh review after a rejected restore and explains legacy revisions", async () => {
  state.legacy = true;
  api.post.mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }));
  await render();
  await click("Revision 1");
  expect(document.body.textContent).toContain(translations["en-US"].legacyMaterials);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => !button("Confirm"));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/revisions/1/restore?expectedWorkspaceId=w", {
    expectedRevision: 2,
  });
  expect(button("Restore this revision")?.disabled ?? true).toBe(true);
  expect(document.body.textContent).toContain(translations["en-US"].restoreConflict);
});

it("paginates the task panel on demand and drops all links after fresh authorization fails", async () => {
  const { WikiTaskPanel } = await import("../src/web/components/materials/task-panel.js");
  let access = true;
  api.get.mockImplementation(async (path: string) => {
    if (!access) throw Object.assign(new Error("Moved"), { status: 404 });
    if (path === "/projects/p/access?expectedWorkspaceId=w") return { canWrite: false, canRestore: false };
    return path.includes("afterId=")
      ? {
          items: [
            {
              ...initial,
              id: "two",
              title: "Manual only",
              count: 0,
              manual: true,
            },
          ],
          next: null,
        }
      : {
          items: [{ ...initial, title: "Mentioned", count: 2, manual: false }],
          next: { title: "Mentioned", id: initial.id },
        };
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <WikiTaskPanel workspaceId="w" projectId="p" taskId="t" />
      </QueryClientProvider>,
    ),
  );
  await until(() => Boolean(button("More linked pages")));
  expect(api.get.mock.calls.filter(([url]) => url.includes("/related-pages?"))).toHaveLength(1);
  expect(document.querySelector(".wiki-related-page-count")?.getAttribute("href")).toContain("&task=t");
  await click("More linked pages");
  await until(() => document.querySelectorAll(".wiki-linked-page").length === 2);
  expect(document.querySelectorAll(".wiki-related-page-count")).toHaveLength(1);
  access = false;
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ["wiki", "u", "w", "p", "task-pages", "t"],
    });
  });
  await until(() => !document.querySelector(".wiki-linked-page"));
  expect(document.body.textContent).not.toContain("Manual only");
});

it("shows only readable task occurrences from the selected revision, including legacy content", async () => {
  const card = ':::wiki rich {"type":"wikiEntityCard","attrs":{"kind":"task","id":"task"}}';
  const old = {
    ...initial,
    revision: 1,
    createdAt: initial.updatedAt,
    content: [card, card].join("\n\n"),
    materials: null,
  };
  api.get.mockResolvedValue([{ ...old, revision: 2, content: "Current article" }, old]);
  api.post.mockResolvedValue(["task"]);
  await render();
  await click("Revision 1");
  const count = () => document.querySelector('.wiki-history-materials [title="Occurrences · 2"]');
  await until(() => Boolean(count()));
  expect(document.querySelector(".wiki-history-materials")?.textContent).toContain("Check changes");
  expect(document.querySelector(".wiki-panel-notice")?.textContent).toContain("material history");
  api.post.mockResolvedValue([]);
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...key.slice(0, -2), "revision-tasks"],
    });
  });
  await until(() => !count());
});

it("compares two non-head revisions, swaps sides and restores the selected revision against the head", async () => {
  const materials = {
    assets: [],
    taskIds: [],
    documents: [],
    unavailableTasks: 0,
  };
  const head = {
    ...initial,
    createdAt: initial.updatedAt,
    revision: 4,
    materials,
  };
  const revisions = [
    head,
    {
      ...head,
      revision: 3,
      title: "Draft",
      content: "First result",
      materials: { ...materials, taskIds: ["task"] },
    },
    { ...head, revision: 2, content: "Second result", restoredFrom: 1 },
    { ...head, revision: 1 },
  ];
  state.page = head;
  api.get.mockResolvedValue(revisions);
  api.post.mockImplementation(async (path: string) =>
    path.includes("/readable-task-ids") ? ["task"] : { ...head, revision: 5 },
  );
  await render();
  await click("Revision 3");
  await click("Compare");
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Compare from"]');
  expect(select).toBeTruthy();
  await act(async () => {
    if (select) {
      select.value = "1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  expect(document.querySelector('[data-side="before"]')?.textContent).toContain("Initial");
  const newSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Compare from"]');
  await act(async () => {
    if (newSelect) {
      newSelect.value = "2";
      newSelect.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const pane = (side: string) => document.querySelector(`[data-side="${side}"]`);
  expect(pane("before")?.textContent).toContain("Second result");
  expect(pane("after")?.textContent).toContain("First result");
  await until(() => Boolean(pane("after")?.textContent?.includes("Check changes")));
  expect(pane("before")?.textContent).toContain("Robin");
  expect(pane("before")?.textContent).toContain("Restored from revision 1");
  await click("Next change");
  expect(document.body.textContent).toContain("2 of 3");
  await click("Compare Markdown source");
  expect(pane("before")?.querySelector("pre")?.textContent).toBe("Second result");
  await click("Compare Markdown source");
  expect(pane("before")?.querySelector("pre")).toBeNull();
  await click("Swap revisions");
  expect(pane("before")?.textContent).toContain("First result");
  expect(pane("after")?.textContent).toContain("Second result");
  expect(api.post.mock.calls.every(([path]) => path.includes("/readable-task-ids"))).toBe(true);
  await click("Restore this revision");
  await click("Confirm");
  await until(() => api.post.mock.calls.some(([path]) => path.includes("/restore?")));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/revisions/2/restore?expectedWorkspaceId=w", {
    expectedRevision: 4,
  });
});

it("allows readers to inspect older batches without offering restore", async () => {
  state.canRestore = false;
  state.page = { ...initial, revision: 21 };
  const history = Array.from({ length: 21 }, (_, i) => ({
    ...state.page,
    revision: 21 - i,
    createdAt: state.page.updatedAt,
    content: `Body ${21 - i}`,
  }));
  api.get.mockImplementation(async (path: string) =>
    path.includes("before=2") ? history.slice(20) : history.slice(0, 20),
  );
  await render();
  await click("Load older revisions");
  await until(() => document.querySelectorAll(".wiki-history-entry").length === 21);
  const oldest = document.querySelectorAll<HTMLButtonElement>(".wiki-history-entry")[20];
  if (!oldest) throw new Error("Missing oldest revision");
  await act(async () => oldest.click());
  expect(api.get).toHaveBeenCalledWith("/projects/p/pages/one/revisions?limit=20&before=2");
  expect(document.querySelector(".wiki-history-body")?.textContent).toContain("Body 1");
  await click("Compare");
  expect(document.querySelector('[data-side="before"]')?.textContent).toContain("Body 21");
  await click("Compare");
  expect(button("Compare")?.getAttribute("aria-pressed")).toBe("false");
  expect(button("Restore this revision")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

it("retries the first and older batches without losing the comparison or restoring from an incomplete list", async () => {
  state.page = { ...initial, revision: 21 };
  const rows = Array.from({ length: 21 }, (_, index) => ({
    ...state.page,
    revision: 21 - index,
    content: `Body ${21 - index}`,
    createdAt: initial.updatedAt,
  }));
  api.get
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(rows.slice(0, 20))
    .mockRejectedValueOnce(new Error("Interrupted"))
    .mockResolvedValueOnce(rows.slice(20));
  await render();
  await click("Try again");
  await click("Revision 19");
  await click("Compare");
  await click("Load older revisions");
  await until(() => document.querySelector("nav [role=alert]")?.textContent === translations["en-US"].loadError);
  expect(button("Restore this revision")?.disabled).toBe(true);
  expect(document.querySelector('[data-side="before"]')?.textContent).toContain("Body 18");
  await click("Load older revisions");
  await until(() => document.querySelectorAll(".wiki-history-entry").length === 21);
  expect(button("Restore this revision")?.disabled).toBe(false);
  expect(document.querySelector('[data-side="after"]')?.textContent).toContain("Body 19");
  expect(button("Load older revisions")).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

it("reveals nested collapsed details before scrolling to a change", async () => {
  state.page = { ...initial, title: "New title", content: "New text" };
  await render();
  await click("Compare");
  const pane = document.querySelector('[data-side="after"] .wiki-history-body');
  const marker = document.createElement("span");
  marker.dataset.wikiChange = "1";
  const scroll = vi.fn(() => marker.closest("[hidden]"));
  marker.scrollIntoView = scroll;
  let child = marker;
  for (let i = 0; i < 2; i++) {
    const details = document.createElement("div"),
      button = document.createElement("button"),
      content = document.createElement("div");
    details.dataset.type = "details";
    content.dataset.type = "detailsContent";
    content.hidden = true;
    button.addEventListener("click", () => {
      details.classList.toggle("is-open");
      content.hidden = !content.hidden;
    });
    content.append(child);
    details.append(button, content);
    child = details;
  }
  pane?.append(child);
  await click("Next change");
  await until(() => scroll.mock.calls.length > 0);
  expect(scroll.mock.results[0]?.value).toBeNull();
});
