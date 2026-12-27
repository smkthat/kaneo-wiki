import { checkBrowserLabels } from "./check-browser-labels.mjs";
import { checkBrowserRelations } from "./check-browser-relations.mjs";
import { checkBrowserCompact } from "./check-browser-compact.mjs";
import { checkBrowserEditorModes } from "./check-browser-editor-modes.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const origin = "http://127.0.0.1:42881";
const fixture = JSON.parse(await readFile(process.argv[2], "utf8"));
const browser = await chromium.launch({ channel: process.env.WIKI_BROWSER_CHANNEL });
const errors = [];
const api = `/api/plugins/wiki/projects/${fixture.projectId}/pages`;
const url = `/dashboard/workspace/${fixture.workspaceId}/plugin/wiki/docs#project=${fixture.projectId}&page=`;
const options = (data) => ({ data, headers: { origin } });

async function login(account, width = 1400) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width, height: 900 },
    hasTouch: width <= 390,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  context.setDefaultTimeout(15000);
  await context.route("**/*", (route) =>
    [origin, "http://127.0.0.1:42883"].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  const auth = await page.request.post("/api/auth/sign-in/email", options(fixture[account]));
  assert(auth.ok(), `Sign-in failed for ${account}`);
  // Configure only the new, disposable browser context and fixture account.
  const language = await page.request.post(
    "/api/auth/update-user",
    options({ locale: account === "viewer" ? "ru-RU" : "en-US" }),
  );
  assert(language.ok(), "Fixture locale update failed");
  return page;
}

async function checkRestoredSource(owner, editor, card) {
  const title = "Restored compass page";
  const prefix = "\uFEFF---\r\n# Keep this comment\r\ncustom: original\r\ntags: [QA]\r\n---\r\n";
  const content =
    prefix +
    [
      "🧭 Start",
      ":::wiki rich " + JSON.stringify(card),
      "Second reference",
      ":::wiki rich " + JSON.stringify(card),
      "Closing line",
    ].join("\r\n\r\n");
  const created = await owner.request.post(api, options({ title, parentId: null, content }));
  assert.equal(created.status(), 201);
  const first = await created.json();
  const path = api + "/" + first.id;
  const read = async () => {
    const response = await owner.request.get(path);
    assert.ok(response.ok());
    return response.json();
  };
  const altered = await owner.request.patch(
    path,
    options({ title, content: content.replace("original", "changed"), expectedRevision: first.revision }),
  );
  assert.ok(altered.ok());
  assert.ok(
    (
      await owner.request.post(
        path + "/revisions/" + first.revision + "/restore",
        options({ expectedRevision: (await altered.json()).revision }),
      )
    ).ok(),
  );
  const pin = await owner.request.put(
    api.replace(/pages$/, "tasks/") + fixture.taskId + "/pages/" + first.id,
    options({}),
  );
  assert.ok(pin.ok());
  const baseline = await read();
  assert.equal(baseline.content, content);
  const enter = async (client) => {
    await client.getByRole("button", { name: "Edit", exact: true }).click();
    await client.locator(".wiki-live-page .wiki-editor-content").waitFor();
  };
  const exchange = (client) =>
    client.waitForResponse((response) => response.ok() && new URL(response.url()).pathname === path + "/sync");
  for (const [client, width] of [
    [owner, 320],
    [editor, 390],
  ]) {
    await client.setViewportSize({ width, height: 900 });
    await client.goto(url + first.id);
    await enter(client);
  }
  for (let visit = 0; visit < 2; visit++) {
    await owner.locator(".wiki-related-progress button").click();
    const finder = owner.locator(".wiki-task-finder");
    await finder.getByText("1 of 2").waitFor();
    await finder.getByRole("button", { name: "Previous occurrence" }).click();
    await finder.getByText("2 of 2").waitFor();
    await owner.keyboard.press("Escape");
    for (let poll = 0; poll < 2; poll++) await Promise.all([exchange(owner), exchange(editor)]);
    const head = await read();
    assert.equal(head.revision, baseline.revision);
    assert.deepEqual(Buffer.from(head.content), Buffer.from(content));
    if (visit === 0) {
      await owner.getByRole("button", { name: "Done", exact: true }).click();
      await enter(owner);
    }
  }

  // Removing a label stays local on both mobile widths across a successful poll.
  for (const client of [owner, editor]) {
    await client.getByRole("button", { name: "Edit labels", exact: true }).click();
    await client.getByRole("option", { name: "QA", exact: true }).click();
    await client.keyboard.press("Escape");
    await exchange(client);
    await client.locator('.wiki-sync[data-status="pending"]').waitFor();
    assert.equal((await read()).content, content);
  }
  // Give the peer a distinct local set, then let the owner finish first.
  await editor.getByRole("button", { name: "Edit labels", exact: true }).click();
  const field = editor.locator(".wiki-label-picker input");
  await field.fill("C#");
  await field.press("Enter");
  await owner.getByRole("button", { name: "Done", exact: true }).click();
  await owner.getByRole("button", { name: "Edit", exact: true }).waitFor();
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  const notice = editor.locator(".wiki-panel-notice").filter({ hasText: "The saved labels changed" });
  await notice.getByText("C#", { exact: true }).waitFor();
  const download = editor.waitForEvent("download");
  await notice.getByRole("button", { name: "Download draft" }).click();
  assert.equal(await readFile(await (await download).path(), "utf8"), content.replace("tags: [QA]", 'tags: ["C#"]'));
  await notice.getByRole("button", { name: "Keep my labels for Done" }).click();
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await editor.getByRole("button", { name: "Edit", exact: true }).waitFor();
  assert.equal((await read()).content, content.replace("tags: [QA]", 'tags: ["C#"]'));

  await enter(owner);
  await owner.getByRole("button", { name: "Markdown source", exact: true }).click();
  const manual = owner.locator("form.wiki-panel-form");
  await manual.getByRole("button", { name: "Edit labels", exact: true }).click();
  const label = owner.locator(".wiki-label-picker input");
  await label.fill("Ochre draft");
  await label.press("Enter");
  const dialog = owner.locator("dialog[open]");
  await dialog.locator('input[type="color"]').fill("#345678");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const latest = await read();
  const remote = latest.content.replace("custom: original", "custom: remote").replace('tags: ["C#"]', 'tags: ["QA"]');
  const remoteTitle = "Renamed compass page";
  assert.ok(
    (
      await editor.request.patch(
        path,
        options({ title: remoteTitle, content: remote, expectedRevision: latest.revision }),
      )
    ).ok(),
  );
  const source = manual.locator("textarea");
  await source.focus();
  await source.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
  await owner.keyboard.insertText("!");
  const conflict = owner.waitForResponse(
    (response) => new URL(response.url()).pathname === path && response.request().method() === "PATCH",
  );
  await manual.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await conflict).status(), 409);
  assert.equal((await read()).content, remote);
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS) await owner.setViewportSize({ width: 1100, height: 950 });
  await manual.getByRole("button", { name: "Show the latest saved revision" }).click();
  const headers = manual.locator(".wiki-panel-disclosure pre.wiki-editor-source-readonly");
  assert.deepEqual(await headers.allTextContents(), [
    prefix.replace("custom: original", "custom: remote").replace("tags: [QA]", 'tags: ["QA"]'),
    prefix.replace("tags: [QA]", 'tags: ["C#","Ochre draft"]'),
  ]);
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS) {
    for (const [heading, file] of [
      ["Saved header", "11_review_headers.png"],
      ["Draft header", "11b_draft_header.png"],
    ]) {
      const section = manual.getByRole("heading", { name: heading, exact: true }).locator("..");
      await section.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await owner.waitForFunction(
        (el) => {
          const rect = el.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          return [rect.top + 2, rect.bottom - 2].every((y) => el.contains(document.elementFromPoint(x, y)));
        },
        await section.elementHandle(),
      );
      await section.screenshot({
        path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/" + file,
        animations: "disabled",
      });
    }
  }
  await manual.getByRole("button", { name: /Review draft against revision/ }).click();
  const savedResponse = owner.waitForResponse(
    (response) => new URL(response.url()).pathname === path && response.request().method() === "PATCH",
  );
  await manual.getByRole("button", { name: "Save", exact: true }).click();
  const saved = await savedResponse;
  assert.ok(saved.ok());
  assert.deepEqual(saved.request().postDataJSON().tagColors, [{ name: "Ochre draft", color: "#345678" }]);
  const directory = await owner.request.get(api.replace(/pages$/, "tags"));
  assert.ok(directory.ok());
  assert.equal((await directory.json()).find((label) => label.name === "Ochre draft")?.color, "#345678");
  const dot = owner
    .locator(".wiki-labels .wiki-label-chip")
    .filter({ hasText: "Ochre draft" })
    .locator('i[style*="rgb(52, 86, 120)"]');
  await dot.waitFor();
  assert.equal(await dot.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(52, 86, 120)");
  const published =
    content.replace("custom: original", "custom: remote").replace("tags: [QA]", 'tags: ["C#","Ochre draft"]') + "!";
  assert.equal(saved.request().postDataJSON().content, published);
  assert.equal((await saved.json()).content, published);
  const stored = await read();
  assert.equal(stored.content, published);
  assert.equal(stored.title, remoteTitle);

  await owner.getByRole("button", { name: "Suggest changes", exact: true }).click();
  const review = owner.getByRole("dialog");
  await review.getByRole("tab", { name: "Markdown source", exact: true }).click();
  const proposed = published.replace("Second reference", "Reviewed reference").replace("Closing line", "Closing note");
  await review.getByRole("textbox", { name: "Markdown source", exact: true }).fill(proposed);
  const submitted = owner.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path + "/review/suggestions" && response.request().method() === "POST",
  );
  await review.getByRole("button", { name: "Send suggestions", exact: true }).click();
  const suggestion = await submitted;
  assert.equal(suggestion.status(), 201);
  assert.equal(suggestion.request().postDataJSON().content, proposed);
  assert.equal((await read()).content, published);
  const accepted = owner.waitForResponse((response) => new URL(response.url()).pathname === path + "/review/decisions");
  await review.getByRole("button", { name: "Accept", exact: true }).click();
  assert.ok((await accepted).ok());
  const finalPage = await read();
  assert.equal(finalPage.content, proposed);
  await review.getByRole("button", { name: /Revision \d+ · Accepted/ }).click();
  const decision = review.locator(".wiki-review-notice").filter({ hasText: "Accepted by" });
  await decision.getByText(new RegExp("Accepted by .+ · Revision " + finalPage.revision + "$")).waitFor();
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
    await decision.screenshot({ path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/12_accepted_proposal.png" });
}

try {
  const owner = await login("owner");
  const editor = await login("editor");
  const card = { type: "wikiEntityCard", attrs: { kind: "task", id: fixture.taskId } };
  const page = await owner.request.post(
    api,
    options({
      title: "Release handbook",
      parentId: null,
      content: [
        "Use this guide to prepare the next **Wiki release**. Keep the checklist and the release task together.",
        "## Release checklist",
        "1. Review the editor and test live collaboration.\n2. Verify the upgrade on a copy of the database.\n3. Approve the release package.",
        "## Linked task",
        `:::wiki rich ${JSON.stringify(card)}`,
        "## Rollout",
        "| Phase | Owner | Status |\n| --- | --- | --- |\n| Internal preview | Engineering | Complete |\n| Documentation | Support | In review |",
      ].join("\n\n"),
    }),
  );
  assert.equal(page.status(), 201);
  const pageId = (await page.json()).id;
  const target = url + pageId;
  await owner.goto(target);
  await owner.locator(".wiki-entity-card-link").getByText("Verify the Wiki release").first().waitFor();
  if (process.env.WIKI_CHECK_SCREENSHOT === "1") {
    await owner.evaluate(() => document.fonts.ready);
    await owner.screenshot({ path: "output/wiki-overview.png", animations: "disabled" });
  }
  const viewer = await login("viewer", 390);
  await checkBrowserRelations({
    owner,
    viewer,
    pageUrl: target,
    pagePath: api + "/" + pageId,
    taskId: fixture.taskId,
    projectId: fixture.projectId,
    workspaceId: fixture.workspaceId,
    options,
  });
  await editor.goto(target);
  const area = ".wiki-live-page .wiki-editor-content";
  for (const client of [owner, editor]) {
    await client.getByRole("button", { name: "Edit", exact: true }).click();
    await client.locator(area).waitFor();
  }
  const ownerCount = owner
    .locator(".wiki-related-row")
    .filter({
      has: owner.getByRole("button", { name: "Verify the Wiki release", exact: true }),
    })
    .locator(".wiki-related-progress button");
  await ownerCount.click();
  const finder = owner.locator(".wiki-task-finder");
  await finder.getByText("1 of 4").waitFor();
  await finder.getByRole("button", { name: "Previous occurrence" }).click();
  await finder.getByText("4 of 4").waitFor();
  await owner.keyboard.press("Escape");
  await finder.waitFor({ state: "detached" });
  assert.ok(await ownerCount.evaluate((el) => el === document.activeElement));
  for (const [author, peer, message] of [
    [owner, editor, "Package ready."],
    [editor, owner, "Review complete."],
  ]) {
    const first = author.locator(area).getByText("Use this guide", { exact: false }).first();
    await first.click();
    await author.keyboard.press("Home");
    await author.keyboard.insertText(`${message} `);
    await author.locator(area).getByText(message, { exact: false }).first().waitFor();
    await peer.locator(area).getByText(message, { exact: false }).first().waitFor();
  }
  await editor.context().setOffline(true);
  try {
    await editor.locator(area).getByText("Use this guide", { exact: false }).first().click();
    await editor.keyboard.press("Home");
    await editor.keyboard.insertText("Offline note. ");
    await editor.locator('.wiki-sync[data-status="offline"]').waitFor();
    const heading = owner.locator(area).getByText("Release checklist", { exact: true });
    await heading.click();
    await heading.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await owner.keyboard.insertText(" updated");
    await owner.locator(area).getByText("Release checklist updated", { exact: true }).waitFor();
  } finally {
    await editor.context().setOffline(false);
  }
  const pageApi = api + "/" + new URL(target, origin).hash.split("page=")[1];
  // Cursor name widgets are view decorations and must not enter the author text.
  for (const client of [owner, editor]) {
    await client.waitForFunction((selector) => {
      const body = document.querySelector(selector)?.cloneNode(true);
      if (!body) return false;
      for (const caret of body.querySelectorAll("[data-wiki-caret]")) caret.remove();
      return (
        body.textContent.includes("Offline note.") &&
        [...body.querySelectorAll("h2")].some((heading) => heading.textContent === "Release checklist updated")
      );
    }, area);
  }
  const stored = await owner.request.get(pageApi);
  assert(stored.ok());
  const head = await stored.json();
  assert.match(head.content, /Offline note\./);
  assert.match(head.content, /Release checklist updated/);
  await viewer.goto(target);
  await viewer.getByRole("tab", { name: "Страница", exact: true }).click();
  for (const message of ["Package ready.", "Review complete.", "Offline note.", "Release checklist updated"]) {
    await viewer.locator(".wiki-document-body").getByText(message, { exact: false }).first().waitFor();
  }
  assert.equal(await viewer.getByRole("button", { name: /^(Edit|Редактировать)$/ }).count(), 0);
  await owner.waitForFunction(
    () => document.documentElement.classList.contains("dark") && document.documentElement.lang.startsWith("en"),
  );
  await viewer.waitForFunction(
    () => document.documentElement.classList.contains("light") && document.documentElement.lang.startsWith("ru"),
  );
  await checkBrowserLabels(owner, viewer, fixture.workspaceId);
  const prefix = "\uFEFF---\r\ntags: [QA]\r\n---";
  const headerOnly = await owner.request.post(
    api,
    options({ title: "Header at EOF", content: prefix, parentId: null }),
  );
  assert.equal(headerOnly.status(), 201);
  const draftId = (await headerOnly.json()).id;
  await owner.goto(url + draftId);
  await owner.getByRole("button", { name: "Edit", exact: true }).click();
  await owner.locator(area).click();
  await owner.context().setOffline(true);
  try {
    await owner.keyboard.insertText("First paragraph");
    const download = owner.waitForEvent("download");
    await owner.getByRole("button", { name: "Download draft" }).click();
    assert.equal(await readFile(await (await download).path(), "utf8"), prefix + "\r\nFirst paragraph");
  } finally {
    await owner.context().setOffline(false);
  }
  await owner.locator('.wiki-sync[data-status="saved"]').waitFor();
  const saved = await (await owner.request.get(api + "/" + draftId)).json();
  assert.equal(saved.content, prefix + "\r\nFirst paragraph");
  assert.equal(saved.revision, 2);
  await owner.locator(area).click();
  await owner.keyboard.press("End");
  await owner.keyboard.insertText(" 😀");
  await owner.locator(area + ' [data-type="emoji"][data-name="grinning"]').waitFor();
  await owner.getByRole("button", { name: "Done", exact: true }).click();
  await owner.getByRole("button", { name: "Edit", exact: true }).waitFor();
  await owner.reload();
  await owner.locator('.wiki-document-body [data-type="emoji"][data-name="grinning"]').waitFor();
  const emojiHead = await (await owner.request.get(api + "/" + draftId)).json();
  assert.ok(emojiHead.content.startsWith(prefix + "\r\n"));
  assert.equal(emojiHead.revision, saved.revision + 1);
  await checkRestoredSource(owner, await login("owner", 390), card);
  for (const labelsFirst of [true, false]) {
    const title = "Independent manual edits";
    const source = "\ufeff---\r\nversion: '1' # Keep quoting\r\ntags: [QA]\r\n---\r\nBody\r\n";
    const create = await owner.request.post(api, options({ title, content: source, parentId: null }));
    assert.equal(create.status(), 201);
    const page = await create.json();
    const path = api + "/" + page.id;
    const edits = [
      [owner, source.replace("[QA]", '["Ochre draft"]')],
      [editor, source.replace("'1'", "'2'")],
    ];
    if (!labelsFirst) edits.reverse();
    for (const [client, content] of edits) {
      const result = await client.request.patch(path, options({ title, content, expectedRevision: page.revision }));
      assert.equal(result.status(), 200);
    }
    const result = await owner.request.get(path);
    assert.ok(result.ok());
    const stored = await result.json();
    assert.equal(stored.revision, page.revision + 2);
    assert.equal(stored.content, source.replace("'1'", "'2'").replace("[QA]", '["Ochre draft"]'));
  }
  await checkBrowserCompact({ login, api, url, options, fixture });
  await checkBrowserEditorModes({ login, api, url, options, fixture });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: live task card, two editors, offline draft, emoji input, label conflict, reviewed color and accepted Markdown.",
  );
} finally {
  await browser.close();
}
