// @vitest-environment jsdom

import {
  scope,
  page,
  api,
  suggestion,
  thread,
  client,
  settle,
  button,
  click,
  pollFailure,
  enter,
} from "./review-fixture.js";
import { it, expect } from "vitest";
import { act } from "react";
import { wikiKey } from "../../lib/wiki-data.js";

it("requests only positions and a count until the review opens", async () => {
  expect(api.get.mock.calls.map(([path]) => path)).toEqual([expect.stringMatching(/review\/summary$/)]);
  expect(button("Review")?.textContent).toBe("");
  expect(button("Review")?.title).toBe("Review · Pending: 3");
  await click("Review");
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/suggestions?"));
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/threads?"));
});
it("polls review metadata and reloads only the list that changed", async () => {
  await click("Review");
  const markers = { revision: 4, threads: "1", suggestions: "2" };
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes")) return { ...markers };
    return path.includes("/threads?") ? [thread] : [suggestion];
  });
  const poll = async () => {
    api.get.mockClear();
    await act(async () => {
      await client.refetchQueries({
        queryKey: [...wikiKey(scope), "review", page.id],
        type: "active",
      });
    });
    await settle();
    return api.get.mock.calls.map(([path]) => path);
  };
  expect(await poll()).toEqual([expect.stringMatching(/review\/changes$/)]);
  markers.threads = "3";
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/threads?"),
    expect.stringMatching(/review\/changes$/),
  ]);
  markers.suggestions = "4";
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/suggestions?"),
    expect.stringMatching(/review\/changes$/),
  ]);
  markers.revision = 5;
  expect(await poll()).toEqual([
    expect.stringMatching(/review\/changes$/),
    expect.stringContaining("/threads?"),
    expect.stringMatching(/review\/changes$/),
  ]);
});
it("discards a mixed review snapshot when replies change during pagination", async () => {
  await click("Review");
  await click("Comments");
  let reads = 0;
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/changes"))
      return {
        revision: 4,
        threads: reads ? "fresh" : "changing",
        suggestions: "2",
      };
    reads++;
    return [
      {
        ...thread,
        comments: [{ ...thread.comments[0], body: reads === 1 ? "Mixed" : "Complete" }],
      },
    ];
  });
  await act(async () => {
    await client.refetchQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
      type: "active",
    });
  });
  await settle();
  expect(reads).toBe(2);
  expect(document.body.textContent).toContain("Complete");
  expect(document.body.textContent).not.toContain("Mixed");
});
it("checks full details again when a review is reopened with the same markers", async () => {
  await click("Review");
  await click("Close review");
  api.get.mockClear();
  await click("Review");
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/threads?"));
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/suggestions?"));
});

it("purges hidden discussion and proposal data after a denied summary", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("@Alex");
  await click("Close review");
  await pollFailure(403);
  api.get.mockRejectedValue(Object.assign(new Error("Offline"), { status: 503 }));
  await click("Review");
  expect(button("Comments")?.disabled).toBe(true);
  expect(document.body.textContent).not.toContain("Change title");
  expect(client.getQueryData([...wikiKey(scope), "review", page.id, "snapshot"])).toBeNull();
});
it("hides review data on revoked access even when the next refresh fails", async () => {
  await click("Review");
  await click("Comments");
  await click("Reply");
  await enter("Reply", "Hidden");
  await pollFailure(403);
  expect(document.body.textContent).not.toContain("@Alex");
  expect(document.querySelector("textarea")).toBeNull();
  expect(button("New comment")).toBeUndefined();
  await pollFailure(503);
  expect(document.body.textContent).not.toContain("@Alex");
  expect(button("Accept")).toBeUndefined();
});
it("purges the review when one changed list fails offline and the other is denied", async () => {
  await click("Review");
  await click("Comments");
  expect(document.body.textContent).toContain("@Alex");
  api.get
    .mockResolvedValueOnce({ revision: 4, threads: "3", suggestions: "4" })
    .mockRejectedValueOnce(new Error("Offline"))
    .mockRejectedValueOnce(Object.assign(new Error("Denied"), { status: 403 }));
  await act(async () => {
    await client.invalidateQueries({
      queryKey: [...wikiKey(scope), "review", page.id],
    });
  });
  await settle();
  expect(document.body.textContent).not.toContain("@Alex");
  expect(client.getQueryData([...wikiKey(scope), "review", page.id, "snapshot"])).toBeNull();
});
