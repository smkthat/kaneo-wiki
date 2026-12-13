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
  const page = await browser.newPage({ baseURL: origin, viewport: { width, height: 900 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) =>
    [origin, "http://127.0.0.1:42883"].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
  const auth = await page.request.post("/api/auth/sign-in/email", options(fixture[account]));
  assert(auth.ok(), `Sign-in failed for ${account}`);
  return page;
}

try {
  const owner = await login("owner");
  const editor = await login("editor");
  const card = { type: "wikiEntityCard", attrs: { kind: "task", id: fixture.taskId } };
  const page = await owner.request.post(api, options({
    title: "Release handbook", parentId: null,
    content: [
      "Use this guide to prepare the next **Wiki release**. Keep the checklist and the release task together.",
      "## Release checklist",
      "1. Review the editor and test live collaboration.\n2. Verify the upgrade on a copy of the database.\n3. Approve the release package.",
      "## Linked task",
      `:::wiki ${JSON.stringify(card)}`,
      "## Rollout",
      "| Phase | Owner | Status |\n| --- | --- | --- |\n| Internal preview | Engineering | Complete |\n| Documentation | Support | In review |",
    ].join("\n\n"),
  }));
  assert.equal(page.status(), 201);
  const target = url + (await page.json()).id;
  await owner.goto(target);
  await owner.locator(".wiki-entity-card-link").getByText("Verify the Wiki release").first().waitFor();
  if (process.env.WIKI_CHECK_SCREENSHOT === "1") {
    await owner.evaluate(() => document.fonts.ready);
    await owner.screenshot({ path: "output/wiki-overview.png", animations: "disabled" });
  }
  await editor.goto(target);
  const area = ".wiki-live-page .wiki-editor-content";
  for (const client of [owner, editor]) {
    await client.getByRole("button", { name: "Edit", exact: true }).click();
    await client.locator(area).waitFor();
  }
  for (const [author, peer, message] of [
    [owner, editor, "Package ready."], [editor, owner, "Review complete."],
  ]) {
    const first = author.locator(area).getByText("Use this guide", { exact: false }).first();
    await first.click();
    await author.keyboard.press("Home");
    await author.keyboard.insertText(`${message} `);
    await author.locator(area).getByText(message, { exact: false }).first().waitFor();
    await peer.locator(area).getByText(message, { exact: false }).first().waitFor();
  }
  const viewer = await login("viewer", 390);
  await viewer.goto(target);
  for (const message of ["Package ready.", "Review complete."]) {
    await viewer.locator(".wiki-document-body").getByText(message, { exact: false }).first().waitFor();
  }
  assert.equal(await viewer.getByRole("button", { name: "Edit", exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS: live task card, two editors and mobile reader.");
} finally {
  await browser.close();
}
