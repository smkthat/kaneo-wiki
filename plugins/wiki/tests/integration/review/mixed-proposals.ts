import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerMixedProposalTests({ call, root }: DatabaseFixture) {
  async function mixedProposal(prior: string, label: string, version: number, marked: string, mixedFirst = false) {
    const title = "Mixed change";
    const source = (text: string, label: string, version: number, mark: string) =>
      `\ufeff---\r\n# retain\r\ntags: [${label}]\r\nversion: ${version}\r\n---\r\n${text}\r\n\r\nOther ${mark}\r\n`;
    const base = source("Red river", "Old", 1, "__marked__");
    const mixed = source("Blue river", "Docs", 1, "__marked__");
    const peer = source(prior, label, version, marked);

    const [first, second] = mixedFirst ? [mixed, peer] : [peer, mixed];
    const page = await (await call(root, "POST", { title, content: base })).json();
    const path = root + "/" + page.id;
    const submit = async (content: string, author: string) => {
      const response = await call(path + "/review/suggestions", "POST", { content, baseRevision: 1 }, author);
      expect(response.status).toBe(201);
      return (await response.json()).id as string;
    };
    const decide = (id: string, expectedRevision: number, key?: string) =>
      call(path + "/review/decisions", "POST", { ids: [id], decision: "accept", expectedRevision }, "reviewer", key);
    const firstId = await submit(first, "author-1");
    const secondId = await submit(second, "author-2");
    const initial = await decide(firstId, 1);

    async function finish(status: number, revision: number) {
      expect((await decide(secondId, 2)).status).toBe(status);
      expect(await (await call(path)).json()).toMatchObject({
        revision,
        content: status === 200 ? source("Blue river", "Docs", version, marked) : first,
      });
      expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
      expect(await (await call(path + "/review/summary")).json()).toMatchObject({
        revision,
        pending: status === 200 ? 0 : 1,
      });
    }
    return { path, first, initial, decide, secondId, finish };
  }

  it.each([
    ["Blue river", "Old", 2, "edited"],
    ["Red river", "Old", 2, "*marked*"],
  ] as const)(
    "checks label assignment rights before merging a mixed proposal against %s, %s, version %s and %s",
    async (prior, label, version, marked) => {
      const { path, first, initial, decide, secondId, finish } = await mixedProposal(prior, label, version, marked);
      expect(initial.status).toBe(200);
      expect((await decide(secondId, 2, "update")).status).toBe(403);
      expect(await (await call(path)).json()).toMatchObject({ revision: 2, content: first });
      await finish(200, 3);
    },
  );

  it("merges independent emphasis and text changes when the mixed proposal arrives first", async () => {
    const page = await mixedProposal("Red river", "Old", 2, "*marked*", true);
    expect(page.initial.status).toBe(200);
    await page.finish(200, 3);
  });

  it.each([
    ["Blue river", "Docs", 1, "__marked__", 200, 2],
    ["Blue river", "Docs", 2, "edited", 200, 2],
    ["Green river", "Old", 2, "**marked**", 409, 2],
    ["Blue river", "Other", 2, "**marked**", 409, 2],
  ] as const)(
    "checks a mixed proposal against %s, %s, version %s and %s",
    async (prior, label, version, marked, status, revision) => {
      const page = await mixedProposal(prior, label, version, marked);
      expect(page.initial.status).toBe(200);
      await page.finish(status, revision);
    },
  );

  it.each([false, true])(
    "refuses a merge that would turn body text into metadata (header removed first: %s)",
    async (removeFirst) => {
      const title = "Nested example";
      const prefix = "\ufeff---\r\nversion: 1\r\n---\r\n";
      const base = prefix + "Body\r\n";
      const example = prefix + "---\r\ntags: [Example]\r\n---\r\nBody\r\n";
      const plain = "\ufeffBody\r\n";
      const [first, second] = removeFirst ? [plain, example] : [example, plain];
      const reviewEdits = async (path: string) => {
        const ids = [];
        for (const content of [first, second]) {
          const result = await call(path + "/review/suggestions", "POST", {
            baseRevision: 1,
            content,
          });
          expect(result.status).toBe(201);
          ids.push((await result.json()).id);
        }
        const decide = (id: string, expectedRevision: number) =>
          call(path + "/review/decisions", "POST", {
            decision: "accept",
            ids: [id],
            expectedRevision,
          });
        expect((await decide(ids[0], 1)).status).toBe(200);
        expect((await decide(ids[1], 2)).status).toBe(409);
        expect(await (await call(path + "/review/summary")).json()).toMatchObject({ pending: 1, revision: 2 });
      };
      const directEdits = async (path: string) => {
        const write = (content: string) => call(path, "PATCH", { title, content, expectedRevision: 1 });
        expect((await write(first)).status).toBe(200);
        expect((await write(second)).status).toBe(409);
      };
      for (const apply of [directEdits, reviewEdits]) {
        const { id } = await (await call(root, "POST", { title, content: base })).json();
        const path = root + "/" + id;
        await apply(path);
        expect(await (await call(path + "/revisions")).json()).toMatchObject([
          { revision: 2, content: first },
          { revision: 1, content: base },
        ]);
      }
    },
  );
}
