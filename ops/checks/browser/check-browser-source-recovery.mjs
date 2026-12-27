/** Exercise real maintenance, visual history and retained drafts on the owned disposable host. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** Wait for the requested revision before arming its download event. */
async function expectSourceDownload(owner, button, source) {
  await button.waitFor({ state: "visible" });
  const [download] = await Promise.all([owner.waitForEvent("download"), button.click()]);
  assert.equal(await readFile(await download.path(), "utf8"), source);
}

/** Keep synthetic captures opt-in and separate from credentials and raw fixture exports. */
async function capture(client, name) {
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  for (const theme of ["light", "dark"]) {
    await client.emulateMedia({ colorScheme: theme });
    await client.evaluate((value) => {
      document.documentElement.classList.toggle("dark", value === "dark");
      document.documentElement.classList.toggle("light", value === "light");
    }, theme);
    await client.screenshot({ path: join(directory, name.replace(".png", `_${theme}.png`)), animations: "disabled" });
  }
}

/** Execute synthetic fixture SQL only inside the disposable host owned by the active check. */
function fixtureSQL(input) {
  assert(process.env.WIKI_CHECK_HOST === "1" && /^wiki-check-[a-f0-9]{12}$/.test(process.env.COMPOSE_PROJECT_NAME));
  execFileSync(
    "docker",
    ["compose", "exec", "-T", "postgres", "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-U", "wiki", "-d", "wiki"],
    {
      input,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}

/** Quote synthetic fixture values for the fixed psql statements. */
function literal(text) {
  return "'" + text.replaceAll("'", "''") + "'";
}

/** Seed only the current check project's database, then run its installed maintenance entry point. */
function convertFixture(fixture, id, source) {
  fixtureSQL(`BEGIN; UPDATE wiki_page SET content=${literal(source)} WHERE (workspace_id,project_id,id)=(${literal(fixture.workspaceId)},${literal(fixture.projectId)},${literal(id)});
      UPDATE wiki_revision SET content=${literal(source)} WHERE (workspace_id,project_id,page_id)=(${literal(fixture.workspaceId)},${literal(fixture.projectId)},${literal(id)}); COMMIT;`);
  execFileSync(
    "docker",
    ["compose", "exec", "-T", "kaneo", "node", "/kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs"],
    { stdio: "pipe" },
  );
}

/** Exercise identical stored ranges with unknown and server-certified C origins through the actual dialog. */
async function checkAmbiguousDiscussion({ owner, api, url, options, fixture, userId }) {
  const token = "[[page:long_id]]",
    source = token + " a" + " ".repeat(token.length - 2) + "a";
  const created = await owner.request.post(api, options({ title: "Discussion target verification", content: source }));
  assert.equal(created.status(), 201);
  const page = await created.json(),
    path = `${api}/${page.id}/review`;
  const anchor = { revision: 1, format: "body-v1", from: 18, to: 19, quote: "a" };
  const known = await owner.request.post(path + "/threads", options({ body: "New C target", anchor }));
  assert.equal(known.status(), 201);
  const { id: currentId } = await known.json(),
    id = randomUUID();
  fixtureSQL(`BEGIN;
    INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format)
    VALUES(${literal(fixture.workspaceId)},${literal(fixture.projectId)},${literal(page.id)},${literal(id)},${literal(userId)},1,18,19,'a','body-v1');
    INSERT INTO wiki_comment(workspace_id,project_id,page_id,thread_id,id,author_id,body)
    VALUES(${literal(fixture.workspaceId)},${literal(fixture.projectId)},${literal(page.id)},${literal(id)},${literal(randomUUID())},${literal(userId)},'Retained pre-C target'); COMMIT;`);
  convertFixture(fixture, page.id, source);
  const threads = await (await owner.request.get(path + "/threads")).json();
  assert.equal(threads.find((row) => row.id === id).anchorStatus, "ambiguous");
  assert.equal(threads.find((row) => row.id === id).mappedAnchor, null);
  assert.deepEqual(threads.find((row) => row.id === currentId).mappedAnchor, anchor);
  const summary = await (await owner.request.get(path + "/summary")).json();
  assert.equal(summary.pending, 2);
  assert.deepEqual(
    summary.anchors.map((row) => row.id),
    [currentId],
  );
  await owner.goto(url + page.id);
  await owner.getByRole("button", { name: "Review", exact: true }).click();
  await owner.getByRole("button", { name: "Comments", exact: true }).click();
  const discussion = owner.locator(".wiki-review-thread").filter({ hasText: "Retained pre-C target" });
  const quote = discussion.getByRole("button", { name: "Target needs verification · a", exact: true });
  await quote.waitFor();
  assert(await quote.isDisabled());
  const current = owner.locator(".wiki-review-thread").filter({ hasText: "New C target" });
  assert(await current.getByRole("button", { name: "a", exact: true }).isEnabled());
  await owner.locator(`.wiki-comment-mark[data-wiki-thread="${currentId}"]`).first().waitFor();
  assert.equal(await owner.locator(`.wiki-comment-mark[data-wiki-thread="${id}"]`).count(), 0);
  const reply = discussion.getByRole("button", { name: "Reply", exact: true });
  await reply.focus();
  assert(await reply.evaluate((element) => element === document.activeElement));
  await capture(owner, "25_anchor_verification.png");
  await owner.setViewportSize({ width: 390, height: 900 });
  assert(await quote.isDisabled());
  assert(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture(owner, "26_anchor_verification_mobile.png");
  await owner.getByRole("button", { name: "Close review", exact: true }).click();
}

/** Verify automatic conversion and recovery without changing any persistent preview or installation. */
export async function checkBrowserSourceRecovery({ owner, editor, viewer, api, url, options, fixture, userId }) {
  const prefix = "\uFEFF---\r\ncustom: original\r\n---\r\n";
  const paragraph = {
    type: "paragraph",
    content: [
      { type: "text", text: "Before conversion " },
      { type: "wikiEntityMention", attrs: { kind: "task", id: fixture.taskId } },
      { type: "text", text: " with " },
      { type: "wikiEntityMention", attrs: { kind: "user", id: userId } },
    ],
  };
  const card = { type: "wikiEntityCard", attrs: { kind: "page", id: fixture.pageId } };
  const source = prefix + ":::wiki " + JSON.stringify(paragraph) + "\r\n\r\n:::wiki " + JSON.stringify(card) + "\r\n";
  const initial =
    prefix + `Before conversion [[task:${fixture.taskId}]] with @[user:${userId}]\n\n![[page:${fixture.pageId}]]`;
  const created = await owner.request.post(api, options({ title: "Automatically converted page", content: initial }));
  assert.equal(created.status(), 201);
  const page = await created.json(),
    path = `${api}/${page.id}`,
    target = url + page.id;
  await editor.goto(target);
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  const area = editor.locator('.wiki-editor-content[contenteditable="true"]');
  await area.waitFor();
  await area
    .locator("p")
    .first()
    .evaluate((element) => {
      element.closest('[contenteditable="true"]').focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
  await editor.context().setOffline(true);
  try {
    await editor.keyboard.insertText("Recoverable conversion draft ");
    await editor.locator('.wiki-sync[data-status="offline"]').waitFor();
    convertFixture(fixture, page.id, source);
  } finally {
    await editor.context().setOffline(false);
  }
  await editor.locator('.wiki-sync[data-status="stale"]').waitFor();
  const [draft] = await Promise.all([
    editor.waitForEvent("download"),
    editor.getByRole("button", { name: "Download draft", exact: true }).click(),
  ]);
  assert((await readFile(await draft.path(), "utf8")).includes("Recoverable conversion draft"));
  await capture(editor, "23_conversion_draft.png");
  const head = await (await owner.request.get(path)).json();
  assert.equal(head.revision, page.revision + 1);
  assert(head.content.includes(`[[task:${fixture.taskId}]]`) && head.content.includes(`@[user:${userId}]`));
  assert(!head.content.includes(":::wiki {") && !head.content.includes("Recoverable conversion draft"));
  await owner.goto(target);
  await owner.locator(".wiki-entity-inline").first().waitFor();
  assert.equal(await owner.locator(".wiki-entity-inline").count(), 2);
  await owner.locator(".wiki-entity-inline-title .sr-only").waitFor();
  await owner.locator(".wiki-entity-card").waitFor();
  assert.equal(await owner.locator(".wiki-entity-inline-title .sr-only").count(), 1);
  await capture(owner, "20_conversion_current.png");
  for (const width of [320, 390])
    for (const colorScheme of ["light", "dark"]) {
      await viewer.setViewportSize({ width, height: 900 });
      await viewer.emulateMedia({ colorScheme });
      await viewer.goto(target);
      await viewer.locator(".wiki-entity-inline").first().waitFor();
      assert.equal(await viewer.locator('[contenteditable="true"]').count(), 0);
      assert(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  await capture(viewer, "22_conversion_mobile.png");
  await owner.getByRole("button", { name: "History", exact: true }).click();
  await owner
    .getByRole("navigation", { name: "Page revisions", exact: true })
    .getByRole("button", { name: /^Revision 1\b/ })
    .click();
  const historical = owner.locator('.wiki-history-pane[data-side="after"]');
  await historical.locator(".wiki-entity-inline").first().waitFor();
  const original = historical.getByRole("button", { name: "Download original Markdown", exact: true });
  await expectSourceDownload(owner, original, source);
  await capture(owner, "21_conversion_history.png");
  await owner.getByRole("button", { name: "Compare", exact: true }).click();
  await historical.locator(".wiki-entity-inline").first().waitFor();
  await expectSourceDownload(owner, original, source);
  await capture(owner, "24_conversion_comparison.png");
  await owner.getByRole("button", { name: "Compare Markdown source", exact: true }).click();
  await historical.locator(".wiki-history-source").waitFor();
  await expectSourceDownload(owner, original, source);
  await owner.getByRole("button", { name: "Restore this revision", exact: true }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Restore this revision", exact: true }).click();
  await owner.getByRole("button", { name: "Edit", exact: true }).waitFor();
  const restored = await (await owner.request.get(path)).json();
  assert.equal(restored.content, head.content);
  assert.equal(restored.revision, head.revision + 1);
  const revisions = await (await owner.request.get(path + "/revisions")).json();
  assert.equal(revisions.find((revision) => revision.revision === page.revision).originalContent, source);
  console.log(
    "PASS: automatic legacy conversion, visual history/compare/restore, byte-exact originals, user-only Mention, mobile readers and retained offline draft after generation cutover.",
  );
  await checkAmbiguousDiscussion({ owner, api, url, options, fixture, userId });
  console.log(
    "PASS: unknown-origin quote retained without navigation/highlights, new C target navigable, pending count and desktop/mobile review keyboard access.",
  );
}
