import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerParagraphReviewTests({ call, root }: DatabaseFixture) {
  it.each([false, true])(
    "keeps original Markdown bytes when combining distinct paragraph proposals (reverse %s)",
    async (reverse) => {
      const content =
        "\ufeff---\r\nversion: '1' # Keep\r\n---\r\nFirst pear\r\n\r\nMiddle **unchanged**\r\n\r\nLast apple\r\n";
      const { id } = await (await call(root, "POST", { title: "Independent paragraphs", content })).json();
      const path = root + "/" + id + "/review";
      const proposals = [];
      for (const draft of [
        content.replace("pear", "plum"),
        content.replace("apple", "melon"),
        content.replace("pear", "grape"),
      ]) {
        const result = await call(path + "/suggestions", "POST", {
          baseRevision: 1,
          content: draft,
        });
        expect(result.status).toBe(201);
        proposals.push((await result.json()).id);
      }
      const order = reverse ? [1, 0] : [0, 1];
      for (const [i, index] of order.entries()) {
        const result = await call(path + "/decisions", "POST", {
          decision: "accept",
          ids: [proposals[index]],
          expectedRevision: i + 1,
        });
        expect(result.status).toBe(200);
        const want = i === 1 || index === 0 ? content.replace("pear", "plum") : content;
        expect((await result.json()).content).toBe(i === 1 || index === 1 ? want.replace("apple", "melon") : want);
      }
      expect(
        (
          await call(path + "/decisions", "POST", {
            decision: "accept",
            ids: [proposals[2]],
            expectedRevision: 3,
          })
        ).status,
      ).toBe(409);
    },
  );
}
