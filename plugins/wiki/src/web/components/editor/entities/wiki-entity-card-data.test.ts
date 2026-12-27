/** Verify the fields projected from task and page responses into cards. */
import type { ApiClient } from "@kaneo/plugin-sdk/web";
import { describe, expect, it, vi } from "vitest";
import { fetchCardLabels, fetchCardValues, fetchDeferredText } from "./card-data.js";
import { cardDate, cardExcerpt, checklistProgress, customDisplay } from "./card-text.js";
import { resolveEntity, searchEntities } from "./data.js";

/** Serve synthetic records through the SDK transport boundary. */
function api(data: unknown): ApiClient {
  return { get: vi.fn().mockResolvedValue(data), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
}

describe("Kaneo task days", () => {
  const scope = { userId: "u", projectId: "p", workspaceId: "w" };
  const task = {
    id: "t",
    title: "Rollout",
    projectId: "p",
    startDate: "2026-04-04T17:00:00Z",
    dueDate: "2026-04-05T17:00:00Z",
    dueDateTimeZone: "Asia/Bangkok",
  };

  /** Resolve one host response through the same path as an embedded card. */
  async function resolve(dates: Record<string, unknown>) {
    const apis = { kaneo: api({ ...task, ...dates }), wiki: api({}) };
    const [item] = await resolveEntity(apis, scope, { kind: "task", id: task.id });
    if (!item) throw new Error("Missing task");
    return item;
  }

  it("uses the chosen zone for raw board tasks including both ends of a range", async () => {
    const data = {
      id: scope.projectId,
      workspaceId: scope.workspaceId,
      slug: "P",
      columns: [{ tasks: [task] }],
      plannedTasks: [],
      archivedTasks: [],
    };
    const items = await searchEntities({ kaneo: api({ data }), wiki: api({}) }, scope, "task", "");
    expect(items).toMatchObject([{ start: "2026-04-05", due: "2026-04-06" }]);
  });

  it("resolves each offset separately across a daylight saving transition", async () => {
    const item = await resolve({
      startDate: "2026-03-08T07:30:00Z",
      dueDate: "2026-03-09T07:30:00Z",
      dueDateTimeZone: "America/Los_Angeles",
    });
    expect(item).toMatchObject({ start: "2026-03-07", due: "2026-03-09" });
  });

  it("prefers valid SDK days and falls back independently on malformed or impossible days", async () => {
    expect(await resolve({ startDay: "2028-02-29", dueDay: "2028-03-01" })).toMatchObject({
      start: "2028-02-29",
      due: "2028-03-01",
    });
    expect(await resolve({ startDay: "bad", dueDay: "2026-02-29" })).toMatchObject({
      start: "2026-04-05",
      due: "2026-04-06",
    });
  });

  it("never shifts plain date strings and ignores the zone for a start without a due date", async () => {
    const dates = { startDate: "2026-03-07", dueDate: "2026-03-08", dueDateTimeZone: "America/Los_Angeles" };
    expect(await resolve(dates)).toMatchObject({ start: dates.startDate, due: dates.dueDate });
    expect(await resolve({ dueDate: null })).toMatchObject({ start: task.startDate, due: undefined });
  });

  it("discards invalid dates without shifting an isolated start", async () => {
    expect(await resolve({ dueDate: "bad" })).toMatchObject({ start: task.startDate, due: undefined });
    expect(await resolve({ dueDate: "2026-02-29" })).toMatchObject({ start: task.startDate, due: undefined });
  });

  it.each([null, undefined, "Unknown/Zone"])("keeps local timestamp display for zone %s", async (zone) => {
    const item = await resolve({ dueDateTimeZone: zone });
    expect(item).toMatchObject({ start: task.startDate, due: task.dueDate });
  });
});

describe("Wiki entity card projections", () => {
  it("keeps rich-node literal text opaque while hiding actual entity nodes and attributes", () => {
    const literal = "Keep [[task:literal]] @[user:literal] ![[page:literal]] **plain** `code`";
    const rich =
      ":::wiki rich " +
      JSON.stringify({
        type: "paragraph",
        content: [
          { type: "text", text: literal, marks: [{ type: "wikiEntityLink", attrs: { id: "hidden-mark" } }] },
          { type: "wikiEntityInline", attrs: { kind: "task", id: "hidden-node" } },
        ],
      });
    expect(cardExcerpt("Before [[task:hidden]]\n\n" + rich + "\n\nAfter @[user:hidden]")).toBe(
      "Before " + literal + " After",
    );
    expect(cardExcerpt("```md\n" + rich + "\n```\n\nAfter")).toBe("After");
    expect(cardExcerpt(rich.slice(0, -3))).toBe("");
  });

  it("omits compact entity metadata from excerpts while preserving protected code examples", () => {
    expect(cardExcerpt("Before [[task:secret]] and @[user:private]\n\n![[page:hidden]]{#anchor}\n\nAfter")).toBe(
      "Before and After",
    );
    expect(cardExcerpt("Keep `[[task:literal]]` and `![[page:literal]]`\n\n```md\n![[task:hidden]]\n```")).toBe(
      "Keep [[task:literal]] and ![[page:literal]]",
    );
    expect(cardExcerpt("[Readable label](wiki:task/secret)")).toBe("Readable label");
    expect(cardExcerpt("[[[task:literal]]](https://example.test/guide)")).toBe("[[task:literal]]");
    expect(cardExcerpt(String.raw`before \![[task:hidden]]{#anchor} after`)).toBe(
      "before ![[task:hidden]]{#anchor} after",
    );
  });
  it("uses local days for timestamps and preserves calendar-only custom dates", () => {
    const midnight = new Date(2026, 11, 19, 0, 0);
    const evening = new Date(2026, 11, 19, 23, 59);
    expect(cardDate(midnight.toISOString(), "en-US")).toBe("Dec 19");
    expect(cardDate(evening.toISOString(), "en-US")).toBe("Dec 19");
    expect(cardDate("2026-12-19", "en-US")).toBe("Dec 19");
  });

  it("retains only selected fields of the requested task before caching", async () => {
    const client = api([
      {
        taskId: "a",
        fieldId: "estimate",
        value: "0",
        fieldOptions: ["hidden"],
      },
      { taskId: "b", fieldId: "estimate", value: "42" },
      { taskId: "a", fieldId: "hidden", value: "private" },
      { taskId: "a", fieldId: "empty", value: null },
    ]);
    const result = await fetchCardValues(client, "a", ["estimate", "empty"]);
    expect(client.get).toHaveBeenCalledExactlyOnceWith("/custom-field/task/a");
    expect(result).toEqual({ estimate: "0" });
  });

  it("rejects foreign, empty and deleting labels", async () => {
    const row = {
      taskId: "a",
      workspaceId: "w",
      id: "red",
      name: "Bug",
      color: "red",
    };
    const client = api([
      row,
      { ...row, id: "x", workspaceId: "other" },
      { ...row, id: "y", taskId: "other" },
      { ...row, id: "z", name: " " },
      { ...row, id: "gone", deletionStartedAt: "2026-01-01" },
    ]);
    expect(await fetchCardLabels(client, "w", "a")).toEqual([{ id: "red", name: "Bug", color: "red" }]);
    expect(client.get).toHaveBeenCalledExactlyOnceWith("/label/task/a");
  });

  it("loads just the first authorized chunk for a deferred excerpt", async () => {
    const client = api({ content: "Preview", nextOffset: 32768 });
    expect(await fetchDeferredText(client, "a")).toEqual("Preview");
    expect(client.get).toHaveBeenCalledExactlyOnceWith("/task/a/description?offset=0");
  });

  it("caches a plain excerpt and exact counts instead of retaining the task or page source", async () => {
    const source = '# Review\n\n- [x] ship\n- [ ]\n\n:::wiki rich {"type":"wikiEntityCard","attrs":{"id":"secret"}}';
    const scope = { userId: "u", projectId: "p", workspaceId: "w" };
    const apis = {
      kaneo: api({
        id: "t",
        projectId: "p",
        description: source,
        priority: "no-priority",
      }),
      wiki: api({ id: "page", content: source }),
    };
    const [task] = await resolveEntity(apis, scope, { kind: "task", id: "t" });
    const [page] = await resolveEntity(apis, scope, {
      kind: "page",
      id: "page",
    });
    if (!task || !page) throw new Error("Missing task or page projection");
    expect(task.excerpt).toBe("Review ship");
    expect(task.checklist).toEqual({ completed: 1, total: 2 });
    expect(task.priority).toBeUndefined();
    expect(page.excerpt).toBe("Review ship");
    expect(JSON.stringify([task, page])).not.toContain("secret");
  });

  it("builds page excerpts from the body and keeps the originating workspace", async () => {
    const scope = { userId: "u", projectId: "p", workspaceId: "w" };
    const apis = {
      kaneo: api({}),
      wiki: api({
        id: "page",
        content: `\uFEFF---\r\nversion: 2\r\ntags: [Docs]\r\nnote: ${"x".repeat(34000)}\r\n---\r\n# First paragraph`,
      }),
    };
    const [page] = await resolveEntity(apis, scope, {
      kind: "page",
      id: "page",
    });
    if (!page) throw new Error("Missing page projection");
    expect(page.excerpt).toBe("First paragraph");
    expect(apis.wiki.get).toHaveBeenCalledExactlyOnceWith("/projects/p/pages/page?expectedWorkspaceId=w");
  });

  it("counts quoted and numbered tasks but never shows partial or fenced counts", () => {
    const description = [
      "> - [x] A",
      "  2) [ ] B",
      "  ~~~~md",
      "- [X] C",
      "~~~",
      "- [X] D",
      "~~~~",
      "> ```",
      "> - [x] E",
      "> ```",
      "+ [X] F",
      "[ ] G",
    ].join("\n");
    expect(checklistProgress(description)).toEqual({ completed: 2, total: 3 });
    expect(checklistProgress(description.padEnd(65536))).toEqual({
      completed: 2,
      total: 3,
    });
    expect(checklistProgress(description.padEnd(65537))).toBeNull();
    expect(checklistProgress("- [x] partial", true)).toBeNull();
    expect(checklistProgress("")).toBeNull();
  });

  it("discards markup and embeds, retaining only readable text from Wiki directives", () => {
    const source = [
      "# Team **report**",
      "[Roadmap](https://internal.invalid/secret) ![Hidden](https://example.test/asset)",
      ':::wiki rich {"type":"wikiEntityCard","attrs":{"id":"secret"}}',
      ':::wiki rich {"type":"paragraph","content":[{"type":"text","text":"Approved","marks":[{"type":"wikiEntityLink","attrs":{"id":"secret"}}]}]}',
      ':::wiki rich {"type":"paragraph","attrs":{"id":"truncated',
    ].join("\n\n");
    expect(cardExcerpt(source)).toBe("Team report Roadmap Approved");
  });

  it.each([
    ["text", "  A  ", "A"],
    ["number", "0", "0"],
    ["dropdown", "Review", "Review"],
    ["boolean", "true", "Field"],
    ["boolean", "false", null],
    ["date", "2026-12-19", "Dec 19"],
    ["date", "other", "other"],
    ["multiselect", '["One","Two","Three"]', "One, Two +1"],
    ["multiselect", "One, Two", "One, Two"],
    ["multiselect", "[]", null],
    ["text", " ", null],
  ])("formats %s values (%s)", (type, raw, expected) => {
    expect(customDisplay({ id: "f", name: "Field", type: type ?? "" }, raw ?? "", "en-US")).toBe(expected);
  });
});
