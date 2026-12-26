// @vitest-environment jsdom
/** Verify review transitions, including saves that outlive a draft or the toolbar. */

import { act } from "react";
import { expect, it, vi } from "vitest";
import type { WikiPage } from "../../../contracts.js";
import {
  api,
  button,
  click,
  deferred,
  enter,
  page,
  pollFailure,
  pressKey,
  refresh,
  renderReview,
  root,
  settle,
  suggestion,
  thread,
} from "./review-fixture.js";

/** Find the active discard confirmation so its Cancel action is unambiguous. */
function discardPrompt() {
  const prompt = document.querySelector<HTMLElement>('[role="alertdialog"]');
  if (!prompt) throw new Error("Missing discard confirmation");
  expect(prompt.textContent).toContain("Discard draft?");
  return prompt;
}

/** Read whether the review draft currently blocks leaving the page. */
function blocksUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it("keeps a draft after canceling close and discards it only after confirmation", async () => {
  const onBusyChange = vi.fn();
  await renderReview(page, { onBusyChange });
  await click("Comment");
  const field = await enter("Add comment", "Keep this draft");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  expect(blocksUnload()).toBe(true);

  await pressKey(field, "Escape");
  const prompt = discardPrompt();
  expect(document.activeElement).toBe(button("Cancel", prompt));
  await click("Cancel", prompt);

  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("Keep this draft");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);

  await click("Close review");
  await click("Discard", discardPrompt());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
  expect(blocksUnload()).toBe(false);
  expect(api.post).not.toHaveBeenCalled();

  await click("Comment");
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add comment"]')?.value).toBe("");
});

it("switches from a dirty discussion to Suggestions only after discarding its reply", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Unsaved reply");
  await click("Comments");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(field.value).toBe("Unsaved reply");
  await click("Suggestions");
  await click("Cancel", discardPrompt());
  expect(button("Comments")?.getAttribute("aria-pressed")).toBe("true");
  expect(field.value).toBe("Unsaved reply");

  await click("Suggestions");
  await click("Discard", discardPrompt());
  expect(button("Suggestions")?.getAttribute("aria-pressed")).toBe("true");
  expect(field.isConnected).toBe(false);
  await click("Comments");
  expect(button("Reply")).toBeDefined();
  expect(document.querySelector('textarea[aria-label="Reply"]')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it("opens the linked suggestion and attaches a comment to that suggestion", async () => {
  await click("Review");
  await refresh([suggestion, { ...suggestion, id: "b", note: "Second" }], [{ ...thread, suggestionId: "b" }]);
  await click("Comments");
  await click("View suggestion");
  await click("Discuss 1");
  await enter("Add comment", "About the second suggestion");
  await click("Post comment");
  expect(api.post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/review\/threads\?/), {
    body: "About the second suggestion",
    suggestionId: "b",
    anchor: undefined,
  });
});

it("sends an alternative based on the original revision and returns to Suggestions without a discard prompt", async () => {
  await click("Review");
  await refresh([{ ...suggestion, baseRevision: 3 }]);
  await click("Suggest an alternative");
  expect(document.body.textContent).toContain("Suggesting on revision 3.");
  await enter("Note for reviewers (optional)", "Alternative");
  api.post.mockResolvedValueOnce({ id: "a" });
  await click("Send suggestions");
  expect(api.post).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/review\/suggestions\?/),
    expect.objectContaining({ baseRevision: 3, content: "One\n\nLast", note: "Alternative" }),
  );
  expect(button("Suggestions")?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(blocksUnload()).toBe(false);
});

it("blocks closing, tab changes and duplicate submissions while a comment is being posted", async () => {
  const posted = deferred<{ id: string }>();
  const onBusyChange = vi.fn();
  api.post.mockReturnValueOnce(posted.promise);
  await renderReview(page, { onBusyChange });
  await click("Comment");
  const field = await enter("Add comment", "Publish once");
  await click("Post comment");

  expect(button("Post comment")?.disabled).toBe(true);
  expect(button("Close review")?.disabled).toBe(true);
  expect(button("Suggestions")?.disabled).toBe(true);
  expect(button("New suggestion")?.disabled).toBe(true);
  await click("Suggestions");
  await pressKey(field, "Escape");
  await pressKey(field, "Enter", { ctrlKey: true });
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(button("Comments")?.getAttribute("aria-pressed")).toBe("true");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  expect(api.post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/review\/threads\?/), {
    body: "Publish once",
    anchor: undefined,
    suggestionId: undefined,
  });

  await act(async () => posted.resolve({ id: "submitted" }));
  await settle();
  expect(field.isConnected).toBe(false);
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
  expect(button("Close review")?.disabled).toBe(false);
  await click("Close review");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("retains the comment if saving before a suggestion fails and uses the saved revision on retry", async () => {
  const flush = vi
    .fn()
    .mockRejectedValueOnce(new Error("Save failed"))
    .mockResolvedValueOnce({ ...page, revision: 6 });
  await renderReview(page, { flush });
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Preserve the unsent reply");

  await click("New suggestion");
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.querySelector('[role="alert"]')?.textContent).toBe("Save or reconnect before suggesting changes.");
  expect(field.value).toBe("Preserve the unsent reply");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(button("New suggestion")?.disabled).toBe(false);
  expect(api.post).not.toHaveBeenCalled();

  await click("New suggestion");
  await click("Discard", discardPrompt());
  expect(dialog?.querySelector('[role="alert"]')).toBeNull();
  expect(dialog?.textContent).toContain("Suggesting on revision 6.");
  expect(field.isConnected).toBe(false);
  expect(flush).toHaveBeenCalledTimes(2);
});

it.each(["resolves", "rejects"] as const)("ignores a page save that %s after the toolbar unmounts", async (result) => {
  const saved = deferred<WikiPage>();
  const flush = vi.fn(() => saved.promise);
  const onBusyChange = vi.fn();
  await renderReview(page, { flush, onBusyChange });
  await click("Comment");
  expect(flush).toHaveBeenCalledOnce();
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  expect(button("Review")?.disabled).toBe(true);
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  await act(async () => root.render(null));
  api.get.mockClear();
  onBusyChange.mockClear();
  await act(async () => {
    if (result === "resolves") saved.resolve({ ...page, revision: 6 });
    else saved.reject(new Error("Save failed"));
  });
  await settle();
  expect(document.querySelector('[role="dialog"], [role="alert"]')).toBeNull();
  expect(onBusyChange).not.toHaveBeenCalled();
  expect(api.get).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it.each(["resolves", "rejects"] as const)("ignores a page save that %s after access is revoked", async (result) => {
  const saved = deferred<WikiPage>();
  const flush = vi.fn(() => saved.promise);
  const onBusyChange = vi.fn();
  await renderReview(page, { flush, onBusyChange });
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Draft awaiting review");
  expect(blocksUnload()).toBe(true);
  await click("New suggestion");
  expect(flush).toHaveBeenCalledOnce();
  expect(button("Close review")?.disabled).toBe(true);
  await pollFailure(403);
  expect(field.isConnected).toBe(false);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(blocksUnload()).toBe(false);
  expect(document.body.textContent).toContain("Review access is no longer available.");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);

  const retry = button("Retry");
  retry?.focus();
  await act(async () => {
    if (result === "resolves") saved.resolve({ ...page, revision: 6 });
    else saved.reject(new Error("Save failed"));
  });
  await settle();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(document.activeElement).toBe(retry);
  expect(document.body.textContent).toContain("Review access is no longer available.");
  expect(document.querySelector("textarea")).toBeNull();
  expect(button("New suggestion")).toBeUndefined();
  expect(button("Comment")?.disabled).toBe(true);
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
  expect(button("Close review")?.disabled).toBe(false);
  await refresh([suggestion]);
  await click("Comments");
  expect(button("Reply")).toBeDefined();
  expect(document.querySelector("textarea")).toBeNull();
  expect(blocksUnload()).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
  expect(api.patch).not.toHaveBeenCalled();
  expect(api.delete).not.toHaveBeenCalled();
});

it("drops the old transition even if review access returns before the save completes", async () => {
  const saved = deferred<WikiPage>();
  await renderReview(page, { flush: () => saved.promise });
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Unavailable draft");
  await click("New suggestion");
  await pollFailure(403);
  await refresh([suggestion]);
  expect(button("Retry")).toBeUndefined();
  await act(async () => saved.resolve({ ...page, revision: 6 }));
  await settle();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(button("Suggestions")?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("textarea")).toBeNull();
  await click("New suggestion");
  expect(document.body.textContent).toContain("Suggesting on revision 6.");
  expect(api.post).not.toHaveBeenCalled();
});
