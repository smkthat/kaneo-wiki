import assert from "node:assert/strict";
import { join } from "node:path";

const materialsTab = (page) => page.getByRole("tab", { name: /^(Materials|Материалы)$/ });
export async function showCompactMaterials(page) {
  const tab = materialsTab(page);
  await tab.waitFor();
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
}

// Exercise the rendered browser layout, including CSS hiding and real focus movement.
export async function checkBrowserMaterials(owner, pageUrl, pagePath) {
  const sections = owner.locator(".wiki-materials [data-material-kind]");
  const taskSection = owner.locator('.wiki-materials [data-material-kind="tasks"]');
  const documents = owner.locator('.wiki-materials [data-material-kind="documents"]');
  const toggles = sections.locator("h3 button[aria-expanded]");
  assert.equal(await toggles.count(), 3, "All three material sections keep independent toggles");
  await taskSection.locator(".wiki-material-count:visible").waitFor();
  await documents.locator(".wiki-material-count:visible").waitFor();
  const initial = await toggles.evaluateAll((items) => items.map((item) => item.getAttribute("aria-expanded")));
  const body = taskSection.locator(".wiki-material-body");
  const toggle = taskSection.locator("h3 button");
  const row = body.locator(".wiki-related-row").first();
  const focusable = row.locator(".wiki-related-title").first();
  assert.ok(await row.isVisible(), "Populated tasks start expanded");
  const label = (await toggle.textContent()).trim();
  await focusable.focus();
  // Programmatic activation preserves row focus until the disclosure recovers it.
  await toggle.evaluate((button) => button.click());
  await owner.waitForFunction(() => {
    const section = document.querySelector('[data-material-kind="tasks"]');
    const content = section?.querySelector(".wiki-material-body");
    return (
      content && getComputedStyle(content).display === "none" && document.activeElement === section.querySelector("h3")
    );
  });
  assert.equal(await row.isVisible(), false, "Collapsed rows are absent from actual browser layout");
  assert.equal(await body.boundingBox(), null, "Collapsed content has no rendered box");
  const toc = owner.locator(".wiki-toc .wiki-toc-link").filter({ hasText: label });
  assert.equal(await toc.count(), 1, "Confirmed task rows have one desktop TOC child");
  await toc.click();
  await owner.waitForFunction(() => {
    const section = document.querySelector('[data-material-kind="tasks"]');
    const content = section?.querySelector(".wiki-material-body");
    return (
      content && getComputedStyle(content).display !== "none" && document.activeElement === section.querySelector("h3")
    );
  });
  assert.ok(await row.isVisible(), "TOC navigation opens the section before heading focus");
  assert.ok(await body.boundingBox(), "Expanded content restores its rendered box");
  const bulk = owner.locator(".wiki-materials-heading button");
  await bulk.click();
  for (const section of [documents, taskSection]) {
    assert.equal(
      await section.locator(".wiki-material-body").isVisible(),
      false,
      "Bulk collapse hides confirmed content",
    );
  }
  await bulk.click();
  for (const section of [documents, taskSection]) {
    assert.ok(await section.locator(".wiki-material-body").isVisible(), "Bulk expand restores confirmed content");
  }
  for (let index = 0; index < initial.length; index++) {
    const button = toggles.nth(index);
    if ((await button.getAttribute("aria-expanded")) !== initial[index]) await button.click();
  }
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  const preview = await owner.context().newPage();
  try {
    const welcome = new URL(pageUrl, owner.url());
    welcome.hash = "";
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      await preview.setViewportSize({ width, height });
      await preview.goto(welcome.href);
      const picker = preview.locator(".wiki-empty-document .wiki-project-picker");
      await picker.waitFor();
      const bounds = await picker.boundingBox();
      assert.ok(
        bounds && bounds.height >= 28 && bounds.height <= 52 && bounds.width <= 321,
        JSON.stringify({ width, bounds }),
      );
      if (directory)
        await preview.screenshot({ path: join(directory, `welcome_${width}.png`), animations: "disabled" });
      await picker.focus();
      await picker.press("ArrowDown");
      await preview.getByRole("listbox").waitFor();
      if (width === 1440 && directory)
        await preview.screenshot({ path: join(directory, "welcome_1440_open.png"), animations: "disabled" });
      await preview.keyboard.press("Escape");
      await preview.getByRole("listbox").waitFor({ state: "hidden" });
      await preview.waitForFunction(
        () => document.activeElement?.matches(".wiki-empty-document .wiki-project-picker"),
        undefined,
        { timeout: 3000 },
      );
    }
    await preview.goto(pageUrl);
    const pageTab = preview.getByRole("tab", { name: "Page", exact: true });
    const tab = materialsTab(preview);
    const heading = preview.getByRole("heading", { name: "Release handbook", exact: true });
    const tree = preview.getByRole("button", { name: "Pages", exact: true });
    for (const width of [320, 390]) {
      await preview.setViewportSize({ width, height: 844 });
      await pageTab.click();
      await heading.waitFor();
      assert.equal(await preview.locator(".wiki-materials").isVisible(), false);
      if (directory) await preview.screenshot({ path: join(directory, `page_${width}.png`), animations: "disabled" });
      await tree.click();
      const drawer = preview.getByRole("dialog", { name: "Pages", exact: true });
      await drawer.waitFor();
      await drawer.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((animation) => animation.finished));
      });
      const bounds = await drawer.boundingBox();
      assert.ok(
        bounds &&
          Math.abs(bounds.x) <= 1 &&
          Math.abs(bounds.y) <= 1 &&
          Math.abs(bounds.width - width) <= 1 &&
          Math.abs(bounds.height - 844) <= 1,
        JSON.stringify({ width, bounds }),
      );
      if (directory)
        await drawer.screenshot({ path: join(directory, `pages_drawer_${width}.png`), animations: "disabled" });
      const close = drawer.getByRole("button", { name: "Close", exact: true });
      if (width === 320) {
        await preview.setViewportSize({ width, height: 220 });
        const before = await close.boundingBox();
        const content = drawer.locator(".wiki-drawer-content");
        const scrolled = await content.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          return el.scrollTop;
        });
        assert.ok(scrolled > 0, "The page tree should scroll independently of the drawer header");
        assert.deepEqual(await close.boundingBox(), before);
        await close.click();
      } else {
        await preview.keyboard.press("Escape");
      }
      await preview.getByRole("dialog").waitFor({ state: "hidden" });
      await preview.waitForFunction(() => document.activeElement?.matches(".wiki-reader-pages-button"));
      await preview.setViewportSize({ width, height: 844 });
      await showCompactMaterials(preview);
      assert.equal(await heading.isVisible(), false);
      for (const kind of ["documents", "tasks", "attachments"]) {
        const group = preview.locator(`[data-material-kind="${kind}"]`);
        await group.locator("h3").waitFor();
        const titleBox = await group.locator("h3").boundingBox();
        const actionBox = await group.locator(".wiki-actions button").last().boundingBox();
        assert.ok(actionBox && titleBox && actionBox.x >= titleBox.x + titleBox.width - 1);
      }
      const groups = await preview.locator(".wiki-materials [data-material-kind]").evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, bottom } = node.getBoundingClientRect();
          return { x, y, width, bottom };
        }),
      );
      for (let index = 1; index < groups.length; index++) {
        assert.ok(Math.abs(groups[index - 1].bottom - groups[index].y) <= 1, "Compact groups are adjacent");
      }
      const toolbar = await preview.locator(".wiki-reader-mobile-toolbar").boundingBox();
      assert.ok(toolbar && Math.abs(groups[0].x - toolbar.x) <= 1 && Math.abs(groups[0].width - toolbar.width) <= 1);
      assert.equal(await preview.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    const linkedTasks = preview.locator('[data-material-kind="tasks"]');
    await linkedTasks.locator(".wiki-related-progress button").first().click();
    await preview.locator(".wiki-task-finder").waitFor();
    await heading.waitFor();
    await showCompactMaterials(preview);
    const taskToggle = linkedTasks.locator("h3 button");
    await taskToggle.click();
    await preview.keyboard.press("Escape");
    await preview.locator(".wiki-task-finder").waitFor({ state: "detached" });
    await preview.waitForFunction(() => document.activeElement?.matches('[data-material-kind="tasks"] h3 button'));
    await taskToggle.click();
    // A permitted reader can attach from the group and download the resulting archive.
    const files = preview.locator('[data-material-kind="attachments"]');
    const samples = [
      { name: "release-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Review notes"), size: "12B" },
      {
        name: "release-handbook-resource-index.json",
        mimeType: "application/vnd.api+json",
        buffer: Buffer.from('{"data":[]}'.padEnd(2400)),
        size: "2.4kB",
      },
    ];
    for (const { name, mimeType, buffer, size } of samples) {
      const chosen = preview.waitForEvent("filechooser");
      await files.getByRole("button", { name: "Attach a file", exact: true }).click();
      await (await chosen).setFiles({ name, mimeType, buffer });
      const row = files
        .locator('[data-kind="attachment"]')
        .filter({ has: preview.getByRole("button", { name, exact: true }) });
      await row.waitFor();
      assert.equal(await row.locator(".wiki-asset-mime").textContent(), mimeType);
      assert.equal(await row.locator(".wiki-asset-size").textContent(), size);
      assert.equal(await row.locator("svg").count(), 0);
    }
    const lastRow = files.locator('[data-kind="attachment"]').last();
    for (const width of [320, 390, 391, 1440]) {
      await preview.setViewportSize({ width, height: 844 });
      await lastRow.scrollIntoViewIfNeeded();
      for (const row of await files.locator('[data-kind="attachment"]').all()) {
        const [title, mime, size] = await Promise.all(
          [".wiki-related-title", ".wiki-asset-mime", ".wiki-asset-size"].map((selector) =>
            row.locator(selector).boundingBox(),
          ),
        );
        const box = await row.boundingBox();
        assert.ok(box && box.height === 40 && title && mime && size && title.width > 0 && mime.width > 0);
        assert.ok(
          title.x + title.width <= mime.x + 1 &&
            mime.x + mime.width <= size.x + 1 &&
            size.x + size.width <= box.x + box.width,
        );
      }
      assert.equal(await lastRow.evaluate((el) => getComputedStyle(el).borderBottomWidth), "0px");
      if (directory)
        await files.screenshot({ path: join(directory, `attachments_${width}.png`), animations: "disabled" });
    }
    await preview.setViewportSize({ width: 390, height: 844 });
    await showCompactMaterials(preview);
    const archive = files.getByRole("button", { name: "Download attachments ZIP", exact: true });
    const [download] = await Promise.all([preview.waitForEvent("download"), archive.click()]);
    assert.equal(download.suggestedFilename(), "attachments.zip");
    assert.equal(await download.failure(), null);
    if (directory)
      await preview.screenshot({ path: join(directory, "materials_390_disclosure.png"), animations: "disabled" });
    await preview.setViewportSize({ width: 391, height: 844 });
    await tab.waitFor({ state: "hidden" });
    await heading.waitFor();
    await files.getByRole("heading").waitFor();
    assert.ok(await preview.locator(".wiki-document-body").isVisible());
    await checkCompactRecovery(preview, pagePath);
  } finally {
    await preview.close();
  }
}

// Simulate a blocked window and transient API failures only in this browser tab.
async function checkCompactRecovery(page, pagePath) {
  const assetsPath = pagePath + "/assets";
  const downloadPath = assetsPath + "/example/download";
  const fail = (route) => route.fulfill({ status: 503, json: { message: "Temporarily unavailable" } });
  await page.route(
    (url) => url.pathname === pagePath,
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, content: `[Inline file](${downloadPath})` } });
    },
  );
  const listRoute = (url) => url.pathname === assetsPath;
  await page.route(listRoute, fail);
  const downloadRoute = (url) => url.pathname === downloadPath;
  await page.route(downloadRoute, (route) => route.fulfill({ json: { url: "https://example.test/download" } }));
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const inline = page.locator(".wiki-document-body").getByRole("link", { name: "Inline file" });
  await inline.click();
  const fallback = page.getByRole("link", { name: "Download", exact: true });
  await fallback.waitFor();
  assert.equal(await fallback.getAttribute("href"), "https://example.test/download");
  await page.route(downloadRoute, fail);
  await inline.click();
  await page.getByRole("alert").filter({ hasText: "Could not prepare the download." }).waitFor();
  assert.equal(await fallback.count(), 0);

  await showCompactMaterials(page);
  const group = page.locator('[data-material-kind="attachments"]');
  const toggle = group.locator("h3 button");
  const retry = group.getByRole("button", { name: "Try again", exact: true });
  await retry.waitFor();
  assert.ok(await toggle.isDisabled());
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await page.unroute(listRoute, fail);
  await retry.click();
  await group.getByRole("button", { name: "release-notes.txt", exact: true }).waitFor();
  assert.ok(await toggle.isEnabled());
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await group.locator(".wiki-material-body").isVisible(), false);
}
