/** Check card preference versioning, isolation and validation against PostgreSQL. */
import { assert, expect, it } from "vitest";
import { fixture } from "./host.js";
import type { DatabaseFixture } from "./database.js";

/** Register card settings scenarios using the suite's isolated database. */
export function registerCardDefaultTests({ call, pool, openPair }: DatabaseFixture) {
  it("allows one card default writer per version, including initial creation and reset", async () => {
    const { initial, open, page } = await openPair("Card settings");
    const history = async () => (await call(`${page}/revisions`)).json();
    const before = await history();
    const path = "/projects/p1/card-defaults";
    const read = async () => (await call(path, "GET", undefined, "reader")).json();
    const save = (version: number, preferences: object) =>
      call(`${path}/task`, "PUT", { version, preferences }, "settings-admin");
    expect(await read()).toEqual({});
    expect((await save(1, {})).status).toBe(409);
    for (const version of [0, 1]) {
      const choices = [
        {
          lines: 2,
          order: ["custom:a", "custom:b"],
          visible: { "custom:a": true },
        },
        {
          lines: 3,
          order: ["custom:b", "custom:a"],
          visible: { "custom:a": false },
        },
      ];
      const responses = await Promise.all(choices.map((choice) => save(version, choice)));
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const winner = responses.findIndex((response) => response.ok);
      const response = responses[winner];
      const preferences = choices[winner];
      assert.isDefined(response, "Missing successful settings response");
      assert.isDefined(preferences, "Missing settings for the successful request");
      const task = { version: version + 1, preferences };
      expect(await response.json()).toEqual(task);
      expect(await read()).toEqual({ task });
    }
    expect((await save(1, {})).status).toBe(409);
    expect(await (await save(2, {})).json()).toEqual({
      version: 3,
      preferences: {},
    });
    expect((await save(0, { lines: 2 })).status).toBe(409);
    expect(await read()).toEqual({ task: { version: 3, preferences: {} } });
    expect(await open()).toEqual(initial);
    expect(await history()).toEqual(before);
  });

  it("isolates card defaults by authenticated workspace, project and kind", async () => {
    const { call, projects } = fixture(() => pool);
    projects.set("cards", "w1");
    projects.set("other", "w1");
    const path = "/projects/cards/card-defaults";
    const save = (kind: string, version: number) => call(`${path}/${kind}`, "PUT", { version, preferences: {} });
    expect((await save("page", 0)).status).toBe(200);
    expect((await save("project", 0)).status).toBe(200);
    expect((await save("user", 0)).status).toBe(200);
    expect(await (await call("/projects/other/card-defaults")).json()).toEqual({});
    projects.set("cards", "w2");
    expect(await (await call(path)).json()).toEqual({});
    expect((await save("user", 1)).status).toBe(409);
    expect((await save("user", 0)).status).toBe(200);
    expect((await save("user", 1)).status).toBe(200);
    projects.set("cards", "w1");
    expect(await (await call(path)).json()).toEqual({
      page: { version: 1, preferences: {} },
      project: { version: 1, preferences: {} },
      user: { version: 1, preferences: {} },
    });
  });

  it("does not expose malformed stored card preferences or report an empty project", async () => {
    const { call, projects } = fixture(() => pool);
    projects.set("malformed", "w1");
    await pool.query(
      `INSERT INTO wiki_card_default (workspace_id, project_id, kind, version, preferences)
       VALUES ('w1', 'malformed', 'page', 1, '{"content":"private text"}')`,
    );
    const response = await call("/projects/malformed/card-defaults", "GET", undefined, "reader");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private text");
  });
}
