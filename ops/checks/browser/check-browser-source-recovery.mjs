/** Keep unsupported experimental entity source and revisions downloadable without conversion. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/** Wait for the requested revision's control before arming the browser download event. */
async function expectSourceDownload(owner, button, source) {
  await button.waitFor({ state: "visible" });
  const [download] = await Promise.all([owner.waitForEvent("download"), button.click()]);
  assert.equal(await readFile(await download.path(), "utf8"), source);
}

export async function checkBrowserSourceRecovery({ owner, api, url, options }) {
  const source =
    '\uFEFF---\r\ncustom: original\r\n---\r\n:::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"legacy-task"}}\r\n';
  const created = await owner.request.post(api, options({ title: "Unsupported source recovery", content: source }));
  assert.equal(created.status(), 201);
  const page = await created.json();
  const path = `${api}/${page.id}`;
  await owner.goto(url + page.id);
  await expectSourceDownload(
    owner,
    owner.getByRole("button", { name: "Download Markdown source", exact: true }),
    source,
  );
  assert.equal(await owner.locator('[data-wiki-entity="wikiEntityCard"]').count(), 0);
  assert.equal((await owner.request.post(path + "/sync/open", options({}))).status(), 422);
  assert.equal((await (await owner.request.get(path)).json()).content, source);
  const edited = await owner.request.patch(
    path,
    options({ title: page.title, content: "Current [[task:current-task]]", expectedRevision: page.revision }),
  );
  assert.equal(edited.status(), 200);
  await owner.reload();
  await owner.getByRole("button", { name: "History", exact: true }).click();
  await owner
    .getByRole("navigation", { name: "Page revisions", exact: true })
    .getByRole("button", { name: /^Revision 1\b/ })
    .click();
  const historical = owner.locator('.wiki-history-pane[data-side="after"]');
  await expectSourceDownload(
    owner,
    historical.getByRole("button", { name: "Download Markdown source", exact: true }),
    source,
  );
  await owner.getByRole("button", { name: "Compare", exact: true }).click();
  await historical.locator(".wiki-history-source").waitFor();
  await expectSourceDownload(
    owner,
    historical.getByRole("button", { name: "Download Markdown source", exact: true }),
    source,
  );
  const revisions = await (await owner.request.get(path + "/revisions")).json();
  assert.equal(revisions.find((revision) => revision.revision === page.revision).content, source);
  console.log(
    "PASS: unsupported old entity source and historical revision download preserve exact BOM/YAML/CRLF bytes; no converter, legacy rendering or automatic rewrite.",
  );
}
