import { expect, it, vi } from "vitest";
import { documentLinkInput, relatedDocumentsMarkdown } from "../src/domain/document-links.js";
import { documentTarget, readDocumentLink } from "../src/domain/document-url.js";
import { expandableIds } from "../src/web/lib/page-tree.js";

it("accepts internal and external URLs and trims the title", () => {
  expect(
    documentLinkInput.parse({
      title: "  Résumé template  ",
      url: " /dashboard/wiki#page=1 ",
    }),
  ).toEqual({ title: "Résumé template", url: "/dashboard/wiki#page=1" });
  expect(
    documentLinkInput.safeParse({
      title: "Spec",
      url: "https://example.com/doc",
    }).success,
  ).toBe(true);
});
it.each([
  "javascript:alert(1)",
  "data:text/html,test",
  "//example.com",
  "/\\evil.com",
  "https://user:pass@example.com/",
  "https://example.com/\nfile",
  "ftp://example.com",
  "relative/path",
])("rejects the unsafe URL %s", (url) => {
  expect(documentLinkInput.safeParse({ title: "Spec", url }).success).toBe(false);
});
it("exports links as valid Markdown without changing the page text", () => {
  expect(relatedDocumentsMarkdown([])).toBe("");
  const result = relatedDocumentsMarkdown([{ title: "A [B]", url: "https://example.com/a>" }]);
  expect(result).toContain("A \\[B\\]");
  expect(result).toContain("https://example.com/a%3E");
});
it("finds all expandable branches, including nested branches", () => {
  const page = (id: string) => ({ id }) as import("../src/contracts.js").PageSummary;
  expect([
    ...expandableIds([
      {
        page: page("a"),
        children: [{ page: page("b"), children: [{ page: page("c"), children: [] }] }],
      },
    ]),
  ]).toEqual(["a", "b"]);
});

it("validates the form fields consistently on the client and server", () => {
  for (const input of [
    { title: " Document ", url: " /dashboard/wiki " },
    { title: "", url: "https://example.com" },
    { title: "x", url: "javascript:alert(1)" },
    { title: "x", url: "https://example.com/doc" },
  ]) {
    const parsed = documentLinkInput.safeParse(input);
    expect(readDocumentLink(input)).toEqual(parsed.success ? parsed.data : null);
  }
});

const canonical = "/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=page%20one";
it("resolves only canonical same-workspace reader URLs and explicit same origins", () => {
  expect(documentTarget(canonical, "w1")).toEqual({
    projectId: "p1",
    pageId: "page one",
  });
  expect(documentTarget(`https://wiki.example${canonical}`, "w1", ["https://wiki.example"])).toEqual({
    projectId: "p1",
    pageId: "page one",
  });
  for (const url of [
    canonical.replace("w1", "w2"),
    canonical + "&page=other",
    canonical + "&project=p2",
    "/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=%00",
    "https://external.example" + canonical,
    "/dashboard/wiki#project=p1&page=a",
    "//wiki.example" + canonical,
    canonical.replace("/docs#", "/docs?x=1#"),
  ])
    expect(documentTarget(url, "w1", ["https://wiki.example"])).toBeNull();
});

it("batches one hundred links by authorized project and never reuses prior request metadata", async () => {
  const { listDocumentLinks } = await import("../src/server/store/document-links.js");
  const links = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    title: `Custom ${i}`,
    url: "/saved",
    target_project_id: `p${i % 10}`,
    target_page_id: "target",
  }));
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("SELECT l.id")) return { rows: links };
    if (sql.includes('AS "pageId"'))
      return {
        rows: [{ pageId: "target", updatedAt: "2026-01-02T00:00:00Z", labels: [] }],
      };
    return { rows: [{ id: "source" }] };
  });
  let active = 0,
    peak = 0;
  const allowed = vi.fn(async () => {
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return true;
  });
  const db = { query } as unknown as import("pg").Pool;
  const scope = { workspaceId: "w1", projectId: "source-project" };
  const first = await listDocumentLinks(db, scope, "source", {
    origins: [],
    canReadProject: allowed,
  });
  expect(first).toHaveLength(100);
  expect(first.every((link) => link.target?.updatedAt === "2026-01-02T00:00:00.000Z")).toBe(true);
  expect(allowed).toHaveBeenCalledTimes(10);
  expect(peak).toBeLessThanOrEqual(4);
  expect(query.mock.calls.filter(([sql]) => sql.includes('AS "pageId"'))).toHaveLength(10);
  query.mockClear();
  const second = await listDocumentLinks(db, scope, "source", {
    origins: [],
    canReadProject: async () => false,
  });
  expect(second.every((link) => !("target" in link))).toBe(true);
  expect(query).toHaveBeenCalledTimes(2);
});
