// @vitest-environment jsdom
/** Verify proposal decisions and navigation across review refreshes. */

import {
  scope,
  page,
  api,
  suggestion,
  client,
  renderReview,
  settle,
  button,
  click,
  chooseFilter,
  refresh,
  pollFailure,
  enter,
  switchToRussian,
} from "./review-fixture.js";
import { it, expect } from "vitest";
import { act } from "react";
import type { Editor } from "@tiptap/core";
import { wikiKey } from "../../lib/wiki-data.js";

const threeChanges = { ...suggestion, baseContent: "First\n\nMiddle\n\nLast", content: "One\n\nTwo\n\nThree" };

/** Match the live position and both highlighted panes after the editor paints. */
async function expectPosition(current: number, total: number) {
  await settle();
  const diff = document.querySelector(".wiki-review-diff");
  expect(diff?.querySelector("[aria-live]")?.textContent).toContain(
    total ? `${current} of ${total}` : "No content changes",
  );
  const active = [...(diff?.querySelectorAll("[data-history-active]") ?? [])];
  expect(active.map((node) => node.getAttribute("data-wiki-change"))).toEqual(
    total ? [String(current - 1), String(current - 1)] : [],
  );
}

it("keeps the nearest change when a proposal shrinks and preserves that position as it grows", async () => {
  await click("Review");
  await refresh([threeChanges]);
  button("Next change")?.focus();
  await click("Next change");
  await click("Next change");
  await expectPosition(3, 3);
  await refresh([{ ...threeChanges, content: "One\n\nTwo\n\nLast" }]);
  await expectPosition(2, 2);
  await refresh([{ ...threeChanges, content: "One\n\nChanged\n\nThree" }]);
  await expectPosition(2, 3);
  expect(document.activeElement).toBe(button("Next change"));
  await refresh([suggestion]);
  await expectPosition(1, 1);
  expect(button("Next change")).toBeUndefined();
  expect(document.activeElement).toBe(document.querySelector(".wiki-review-diff [aria-live]"));
  expect(api.post).not.toHaveBeenCalled();
  expect(api.patch).not.toHaveBeenCalled();
  expect(api.delete).not.toHaveBeenCalled();
});

it("resets empty comparisons without stealing focus from a review decision", async () => {
  await click("Review");
  await refresh([threeChanges]);
  await click("Next change");
  button("Reject")?.focus();
  await refresh([{ ...threeChanges, content: threeChanges.baseContent }]);
  await expectPosition(0, 0);
  expect(button("Previous change")).toBeUndefined();
  expect(button("Next change")).toBeUndefined();
  await refresh([threeChanges]);
  await expectPosition(1, 3);
  expect(document.activeElement).toBe(button("Reject"));
  expect(api.post).not.toHaveBeenCalled();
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
  const t = switchToRussian();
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
  const t = switchToRussian();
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
