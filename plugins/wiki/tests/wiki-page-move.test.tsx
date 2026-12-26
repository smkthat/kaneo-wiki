// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import { type WikiPage } from "../src/contracts.js";
import { wikiHref } from "../src/web/lib/navigation.js";
import { apiError, fixturePage, setupWikiNavigation, t } from "./wiki-navigation-fixture.js";

type Navigation = ReturnType<typeof setupWikiNavigation>;
const movePath = "/projects/p/pages/moving/move?expectedWorkspaceId=w";

/** Open the reader's actual move dialog on a page with siblings and descendants. */
async function openMoveDialog() {
  const wiki = setupWikiNavigation("p", "moving");
  const documents = [
    fixturePage("a", "Manuals", 0),
    fixturePage("b", "Archive", 2),
    fixturePage("preceding", "Quickstart", 3, "a"),
    fixturePage("moving", "Installation", 5, "a"),
    fixturePage("following", "Upgrades", 9, "a"),
    fixturePage("child", "Configure", 0, "moving"),
    fixturePage("grandchild", "Advanced config", 0, "child"),
    fixturePage("nested", "Legacy", 0, "b"),
    fixturePage("nested-child", "Reference", 8, "nested"),
  ];
  wiki.pages.set("p", documents);
  await wiki.render();
  await wiki.press(t("more"));
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const action = items.find((item) => item.textContent?.trim() === t("move"));
  if (!action) throw new Error("Missing reader move action");
  await wiki.click(action);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!dialog) throw new Error("Missing move dialog");
  return { wiki, documents, dialog };
}

/** Open a labeled select and return its available options. */
async function openSelect(wiki: Navigation, dialog: HTMLElement, label: string) {
  const field = [...dialog.querySelectorAll("label")].find((item) => item.textContent === label);
  const trigger = field?.control;
  if (!(trigger instanceof HTMLButtonElement)) throw new Error(`Missing select: ${label}`);
  await wiki.click(trigger);
  await wiki.until(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  const listId = trigger.getAttribute("aria-controls");
  const list = listId ? document.getElementById(listId) : null;
  if (!list) throw new Error(`Missing options for: ${label}`);
  return [...list.querySelectorAll<HTMLElement>('[role="option"]')];
}

/** Choose an available item through the select's keyboard handler. */
async function choose(options: HTMLElement[], label: string) {
  const option = options.find((item) => item.textContent?.trim() === label);
  if (!option) throw new Error(`Missing option: ${label}`);
  await act(async () => {
    option.focus();
    option.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
}

/** Persist a move in the test host and return its updated document. */
function saveMove(wiki: Navigation, parentId: string | null, position: number): WikiPage {
  const documents = wiki.pages.get("p") ?? [];
  const page = documents.find(({ id }) => id === "moving");
  if (!page) throw new Error("Missing fixture page");
  const moved = { ...page, parentId, position };
  wiki.pages.set(
    "p",
    documents.map((item) => (item.id === moved.id ? moved : item)),
  );
  return moved;
}

it("excludes the current branch and clamps a root position when the destination list shrinks", async () => {
  const { wiki, dialog, documents } = await openMoveDialog();
  const parents = await openSelect(wiki, dialog, t("parent"));
  expect(parents.map((item) => item.textContent?.trim())).toEqual([
    t("root"),
    "Manuals",
    "Archive",
    "Quickstart",
    "Upgrades",
    "Legacy",
    "Reference",
  ]);
  await choose(parents, t("root"));
  wiki.pages.set(
    "p",
    documents.filter(({ id }) => id !== "b" && id !== "nested" && id !== "nested-child"),
  );
  await wiki.poll("p", "pages");
  const positions = await openSelect(wiki, dialog, t("position"));
  expect(positions.map((item) => item.textContent?.trim())).toEqual([t("first"), t("after", { title: "Manuals" })]);
  expect(positions.find((item) => item.getAttribute("aria-selected") === "true")?.textContent?.trim()).toBe(
    t("after", { title: "Manuals" }),
  );
  // Dismiss without selecting a new position, so submit must clamp the stale index itself.
  await act(async () => {
    const list = positions[0]?.closest('[role="listbox"]');
    if (!list) throw new Error("Missing position options");
    list.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  wiki.post.mockImplementationOnce(async () => saveMove(wiki, null, 1));
  await wiki.press(t("move"), dialog);
  await wiki.until(() => expect(dialog.isConnected).toBe(false));
  expect(wiki.post.mock.calls).toEqual([[movePath, { parentId: null, position: 1 }]]);
  wiki.expectDocument("Installation");
  expect(location.hash).toBe(new URL(wikiHref("w", "p", "moving"), location.origin).hash);
});

it("reorders a page among its siblings starting from their current order", async () => {
  const { wiki, dialog } = await openMoveDialog();
  const positions = await openSelect(wiki, dialog, t("position"));
  expect(positions.map((item) => item.textContent?.trim())).toEqual([
    t("first"),
    t("after", { title: "Quickstart" }),
    t("after", { title: "Upgrades" }),
  ]);
  expect(positions.find((item) => item.getAttribute("aria-selected") === "true")?.textContent?.trim()).toBe(
    t("after", { title: "Quickstart" }),
  );
  await choose(positions, t("first"));
  wiki.post.mockImplementationOnce(async () => saveMove(wiki, "a", 0));
  await wiki.press(t("move"), dialog);
  await wiki.until(() => expect(dialog.isConnected).toBe(false));
  expect(wiki.post.mock.calls).toEqual([[movePath, { parentId: "a", position: 0 }]]);
  const siblings = [...wiki.host.querySelectorAll(".wiki-tree-link")].map((link) => link.textContent?.trim());
  expect(siblings).toEqual(expect.arrayContaining(["Installation", "Quickstart"]));
  expect(siblings.indexOf("Installation")).toBeLessThan(siblings.indexOf("Quickstart"));
});

it("holds a nested move while pending and keeps its destination for retry", async () => {
  const { wiki, dialog } = await openMoveDialog();
  await choose(await openSelect(wiki, dialog, t("parent")), "Legacy");
  let rejectMove: (reason: Error) => void = (reason) => {
    throw reason;
  };
  const request = new Promise<WikiPage>((_resolve, reject) => {
    rejectMove = reject;
  });
  wiki.post.mockImplementationOnce(() => request);
  await wiki.press(t("move"), dialog);
  await wiki.until(() => expect(wiki.button(t("move"), dialog)?.disabled).toBe(true));
  expect(wiki.button(t("cancel"), dialog)?.disabled).toBe(true);
  expect([...dialog.querySelectorAll<HTMLButtonElement>('[role="combobox"]')].map((item) => item.disabled)).toEqual([
    true,
    true,
  ]);
  await act(async () => {
    const form = dialog.querySelector("form");
    if (!form) throw new Error("Missing move form");
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  expect(dialog.isConnected).toBe(true);
  expect(wiki.post.mock.calls).toEqual([[movePath, { parentId: "nested", position: 1 }]]);
  await act(async () => rejectMove(apiError(503)));
  await wiki.until(() => expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(t("saveError")));
  wiki.post.mockImplementationOnce(async () => saveMove(wiki, "nested", 1));
  await wiki.press(t("move"), dialog);
  await wiki.until(() => expect(dialog.isConnected).toBe(false));
  expect(wiki.post.mock.calls).toEqual(Array(2).fill([movePath, { parentId: "nested", position: 1 }]));
  expect([...wiki.host.querySelectorAll(".wiki-ancestry a")].map((item) => item.textContent)).toEqual([
    "Archive",
    "Legacy",
  ]);
});
