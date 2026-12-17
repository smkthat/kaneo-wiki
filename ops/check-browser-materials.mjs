import assert from "node:assert/strict";
import { join } from "node:path";

// Exercise the rendered browser layout, including CSS hiding and real focus movement.
export async function checkBrowserMaterials(owner, pageUrl) {
  const sections = owner.locator(".wiki-materials [data-material-kind]");
  const taskSection = owner.locator('.wiki-materials [data-material-kind="tasks"]');
  const documents = owner.locator('.wiki-materials [data-material-kind="documents"]');
  const toggles = sections.locator("h3 button[aria-expanded]");
  assert.equal(await toggles.count(), 3, "All three material sections keep independent toggles");
  await taskSection.locator(".wiki-material-count").waitFor();
  await documents.locator(".wiki-material-count").waitFor();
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
    return content && getComputedStyle(content).display === "none" && document.activeElement === section.querySelector("h3");
  });
  assert.equal(await row.isVisible(), false, "Collapsed rows are absent from actual browser layout");
  assert.equal(await body.boundingBox(), null, "Collapsed content has no rendered box");
  const toc = owner.locator(".wiki-toc .wiki-toc-link").filter({ hasText: label });
  assert.equal(await toc.count(), 1, "Confirmed task rows have one desktop TOC child");
  await toc.click();
  await owner.waitForFunction(() => {
    const section = document.querySelector('[data-material-kind="tasks"]');
    const content = section?.querySelector(".wiki-material-body");
    return content && getComputedStyle(content).display !== "none" && document.activeElement === section.querySelector("h3");
  });
  assert.ok(await row.isVisible(), "TOC navigation opens the section before heading focus");
  assert.ok(await body.boundingBox(), "Expanded content restores its rendered box");
  const bulk = owner.locator(".wiki-materials-heading button");
  await bulk.click();
  for (const section of [documents, taskSection]) {
    assert.equal(await section.locator(".wiki-material-body").isVisible(), false, "Bulk collapse hides confirmed content");
  }
  await bulk.click();
  for (const section of [documents, taskSection]) {
    assert.ok(await section.locator(".wiki-material-body").isVisible(), "Bulk expand restores confirmed content");
  }
  for (let index = 0; index < initial.length; index++) {
    const button = toggles.nth(index);
    if (await button.getAttribute("aria-expanded") !== initial[index]) await button.click();
  }
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  if (!directory) return;
  const preview = await owner.context().newPage();
  try {
    const welcome = new URL(pageUrl, owner.url());
    welcome.hash = "";
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await preview.setViewportSize({ width, height });
      await preview.goto(welcome.href);
      const picker = preview.locator(".wiki-empty-document .wiki-project-picker");
      await picker.waitFor({ state: "visible" });
      assert.ok(await picker.isVisible(), "The welcome project picker remains available with the mobile drawer closed");
      await preview.screenshot({ path: join(directory, `welcome_${width}.png`), animations: "disabled" });
    }
    await preview.goto(pageUrl);
    await preview.locator('.wiki-materials [data-material-kind="tasks"] .wiki-related-row').first().waitFor({ state: "visible" });
    await preview.locator(".wiki-materials-heading").scrollIntoViewIfNeeded();
    await preview.screenshot({ path: join(directory, "materials_390_disclosure.png"), animations: "disabled" });
  } finally {
    await preview.close();
  }
}
