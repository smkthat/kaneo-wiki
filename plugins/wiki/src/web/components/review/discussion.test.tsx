// @vitest-environment jsdom

import {
  scope,
  page,
  api,
  author,
  thread,
  root,
  client,
  renderReview,
  button,
  click,
  chooseFilter,
  refresh,
  pollFailure,
  enter,
  switchToRussian,
} from "./review-fixture.js";
import { it, expect, vi } from "vitest";
import { act } from "react";
import { QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { ReviewTools } from "./review-tools.js";
import { wikiKey } from "../../lib/wiki-data.js";

it("keeps ambiguous quotes visible without navigation or highlighting in either locale", async () => {
  await click("Review");
  await click("Comments");
  const ambiguous = { ...thread, anchorStatus: "ambiguous", mappedAnchor: { from: 1, to: 2, revision: 4, quote: "F" } };
  await refresh([], [ambiguous]);
  const quote = document.querySelector<HTMLButtonElement>(".wiki-review-quote");
  expect(quote?.disabled).toBe(true);
  expect(quote?.textContent).toContain("Target needs verification");
  expect(quote?.textContent).toContain("Removed");
  expect(quote?.textContent).not.toContain("Text removed");
  expect(document.querySelector(".wiki-comment-mark")).toBeNull();
  const t = switchToRussian();
  await renderReview();
  expect(document.querySelector(".wiki-review-quote")?.textContent).toContain("Привязка требует проверки");
  expect(document.querySelector<HTMLButtonElement>(".wiki-review-quote")?.disabled).toBe(true);
  expect(button(t("reviewReply"))?.disabled).toBe(false);
});

it("switches the review locale without replacing the comment draft or author content", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Follow-up @Alex");
  const t = switchToRussian();
  await renderReview();
  expect(button(t("reviewClose"))).toBeDefined();
  expect(field.getAttribute("aria-label")).toBe(t("reviewReply"));
  expect(field.value).toBe("Follow-up @Alex");
  expect(button(t("reviewCommentStatus"))?.disabled).toBe(true);
  expect(document.querySelector(".wiki-review-message")?.textContent).toBe("Look at @Alex");
  expect(document.querySelector(".wiki-review-quote")?.textContent).toContain("Removed");
  const date = document.querySelector(".wiki-review-by time");
  expect(date?.getAttribute("title")).toBe(new Date(author.createdAt).toLocaleString("ru-RU"));
  await click(t("reviewSendReply"));
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/thread\/comments\?expectedWorkspaceId=workspace$/), {
    body: "Follow-up @Alex",
  });
});

it("keeps translated filter labels separate from discussion states", async () => {
  const t = switchToRussian();
  await renderReview();
  await click(t("reviewTitle"));
  await click(t("reviewComments"));
  expect(button(t("reviewCommentStatus"))?.textContent).toBe(t("reviewOpen"));
  await chooseFilter(t("reviewCommentStatus"), t("reviewResolved"));
  expect(document.body.textContent).toContain(t("reviewNoResolvedComments"));
  expect(document.querySelector(".wiki-review-comment")).toBeNull();
});

it("shows orphaned discussions and authorizes edits only for the current author", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("Removed");
  expect(document.body.textContent).toContain("@Alex");
  expect(document.body.textContent).not.toContain("Spoof");
  expect(button("Edit comment")).toBeUndefined();
  await click("Resolve");
  expect(api.patch).toHaveBeenCalledWith(
    expect.stringMatching(/review\/threads\/thread\?expectedWorkspaceId=workspace$/),
    { resolved: true },
  );
});

it("lets authors remove their own comments without deleting replies by others", async () => {
  await click("Review");
  await click("Comments");
  const root = {
    ...thread,
    authorId: scope.userId,
    comments: [{ ...thread.comments[0], id: "mine", authorId: scope.userId }],
  };
  await refresh([], [root]);
  expect(button("Delete thread")).toBeDefined();
  await refresh([], [{ ...root, comments: [...root.comments, ...thread.comments] }]);
  expect(button("Delete thread")).toBeUndefined();
  expect(button("Delete comment")).toBeDefined();
});

it("keeps an unsent reply visible after resolution and notifies the host about the draft", async () => {
  const onBusyChange = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={page} onBusyChange={onBusyChange} />
      </QueryClientProvider>,
    ),
  );
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Unsent text");
  await refresh([], [{ ...thread, resolvedAt: "today" }]);
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')?.value).toBe("Unsent text");
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  await refresh([], []);
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')?.value).toBe("Unsent text");
  await click("Cancel");
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
});

it("keeps a reply and the original discussion usable on a failed refresh", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  const field = await enter("Reply", "Follow-up");
  await pollFailure(503);
  expect(document.body.textContent).toContain("@Alex");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("last loaded");
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("Follow-up");
  await click("Send reply");
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/thread\/comments\?expectedWorkspaceId=workspace$/), {
    body: "Follow-up",
  });
});

it("fails an offline comment promptly and allows retry", async () => {
  await click("Comment");
  const field = await enter("Add comment", "Offline draft");
  onlineManager.setOnline(false);
  try {
    api.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await click("Post comment");
    expect(api.post).toHaveBeenCalledOnce();
    expect(button("Post comment")?.disabled).toBe(false);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not save");
    expect(field.value).toBe("Offline draft");
  } finally {
    await act(async () => onlineManager.setOnline(true));
  }
});

it("edits and deletes only the selected comment and refreshes that page's review", async () => {
  await click("Review");
  await click("Comments");
  const mine = { ...thread.comments[0], id: "mine", authorId: scope.userId };
  await refresh([], [{ ...thread, comments: [...thread.comments, mine] }]);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const key = [...wikiKey(scope), "review", page.id];
  const path = "/projects/project/pages/page/review/threads/thread/comments/mine?expectedWorkspaceId=workspace";
  await click("Edit comment");
  await enter("Edit comment", "Updated reply");
  await click("Save changes");
  expect(api.patch).toHaveBeenCalledWith(path, { body: "Updated reply" });
  expect(invalidate.mock.calls).toEqual([[{ queryKey: key }]]);
  await click("Delete comment");
  expect(api.delete).not.toHaveBeenCalled();
  await click("Delete");
  expect(api.delete).toHaveBeenCalledWith(path);
  expect(invalidate.mock.calls).toEqual([[{ queryKey: key }], [{ queryKey: key }]]);
});

it("purges only this page's review when replying loses authorization", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Private reply");
  const key = [...wikiKey(scope), "review"];
  const other = [...key, "other-page", "snapshot"];
  client.setQueryData(other, { threads: [thread] });
  api.post.mockRejectedValueOnce(Object.assign(new Error("Denied"), { status: 403 }));
  await click("Send reply");
  expect(client.getQueryData([...key, page.id, "snapshot"])).toBeNull();
  expect(client.getQueryData([...key, page.id, "summary"])).toBeNull();
  expect(client.getQueryData(other)).toEqual({ threads: [thread] });
  expect(document.querySelector("textarea")).toBeNull();
});
