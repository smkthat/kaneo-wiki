/** Check canonical compact editing and source recovery on the disposable host. */
import assert from "node:assert/strict";
import { checkBrowserSourceRecovery } from "./check-browser-source-recovery.mjs";

/** Place the text cursor without clicking an interactive reference inside the paragraph. */
async function caretAt(paragraph, end = false) {
  await paragraph.evaluate((element, end) => {
    element.closest('[contenteditable="true"]').focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(!end);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, end);
}

export async function checkBrowserCompact({ login, api, url, options, fixture }) {
  const owner = await login("owner");
  const session = await (await owner.request.get("/api/auth/get-session")).json();
  const source = `:::wiki syntax 2\n\nCompact [[task:${fixture.taskId}]] and [authored](wiki:task/${fixture.taskId})\n\n@[user:${session.user.id}]\n\n![[page:${fixture.pageId}]]{#stable-card}\n\n\`[[task:literal]]\`\n\n:::wiki rich {"type":"paragraph","attrs":{"textAlign":"center"},"content":[{"type":"text","text":"Rich fallback"}]}`;
  const created = await owner.request.post(api, options({ title: "Compact browser", content: source }));
  assert.equal(created.status(), 201);
  const document = await created.json();
  const path = `${api}/${document.id}`;
  const target = url + document.id;
  const editor = await login("editor", 390);
  for (const client of [owner, editor]) {
    await client.goto(target);
    await client.getByRole("button", { name: "Edit", exact: true }).click();
    await client.locator('.wiki-editor-content[contenteditable="true"]').waitFor();
  }
  const area = '.wiki-editor-content[contenteditable="true"]';
  await editor.context().setOffline(true);
  try {
    await caretAt(
      editor
        .locator(area + " p")
        .filter({ hasText: "Compact" })
        .first(),
    );
    await editor.keyboard.insertText("Offline ");
    await editor.locator('.wiki-sync[data-status="offline"]').waitFor();
    await caretAt(
      owner
        .locator(area + " p")
        .filter({ hasText: "Compact" })
        .first(),
    );
    await owner.keyboard.insertText("Online ");
    await owner.locator('.wiki-sync[data-status="saved"]').waitFor();
  } finally {
    await editor.context().setOffline(false);
  }
  for (const client of [owner, editor]) {
    await client
      .locator(area + " p")
      .filter({ hasText: "Offline" })
      .first()
      .waitFor();
    await client
      .locator(area + " p")
      .filter({ hasText: "Online" })
      .first()
      .waitFor();
    await client.locator('.wiki-sync[data-status="saved"]').waitFor();
  }
  // @ must query members only, while keyboard insertion remains available on touch viewports.
  const searches = [];
  const observe = (request) => {
    if (/\/search\?|\/pages\?/.test(request.url())) searches.push(request.url());
  };
  owner.on("request", observe);
  await caretAt(owner.locator(area + " p").filter({ hasText: "Rich fallback" }), true);
  await owner.keyboard.insertText(" @Wiki");
  await owner.locator(".wiki-entity-option").first().waitFor();
  assert.equal(searches.length, 0, "@ queried non-user entities");
  await owner.keyboard.press("ArrowDown");
  await owner.keyboard.press("Enter");
  await owner.locator(".wiki-entity-picker").waitFor({ state: "detached" });
  owner.off("request", observe);
  await owner.locator('.wiki-sync[data-status="saved"]').waitFor();
  for (const client of [owner, editor]) await client.getByRole("button", { name: "Done", exact: true }).click();
  await owner.getByRole("button", { name: "Edit", exact: true }).waitFor();
  const head = await (await owner.request.get(path)).json();
  assert.ok(head.content.startsWith(":::wiki syntax 2\n\n"));
  assert.ok(head.content.includes("stable-card") && head.content.includes("Rich fallback"));
  assert.ok(head.content.includes("[[task:literal]]"));
  const viewer = await login("viewer", 320);
  for (const width of [320, 390])
    for (const colorScheme of ["light", "dark"]) {
      await viewer.setViewportSize({ width, height: 900 });
      await viewer.emulateMedia({ colorScheme });
      await viewer.goto(target);
      await viewer.locator(".wiki-document-body").getByText("Rich fallback", { exact: false }).waitFor();
      assert.equal(await viewer.locator('[contenteditable="true"]').count(), 0);
      assert.ok(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  for (const client of [owner, editor]) {
    await client.reload();
    await client.locator(".wiki-document-body").getByText("Offline", { exact: false }).first().waitFor();
    assert.equal((await (await client.request.get(path)).json()).content, head.content);
  }
  console.log(
    "PASS: compact two-client offline convergence, user-only @ keyboard insertion, reload and 320/390 light/dark read-only layouts.",
  );
  await checkBrowserSourceRecovery({ owner, editor, viewer, api, url, options, fixture, userId: session.user.id });
  for (const client of [owner, editor, viewer]) await client.context().close();
}
