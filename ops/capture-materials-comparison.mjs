import { showCompactMaterials } from "./check-browser-materials.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";

// Capture both native surfaces in the same authenticated disposable browser context.
export async function captureMaterialsComparison(owner, pageUrl, workspaceId, projectId, title) {
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  if (!directory) return;
  const wiki = await owner.context().newPage();
  const board = await owner.context().newPage();
  try {
    await board.addInitScript(() => {
      localStorage.setItem(
        "user-preferences",
        JSON.stringify({ state: { theme: "dark", viewMode: "list" }, version: 0 }),
      );
    });
    await Promise.all([
      wiki.goto(pageUrl),
      board.goto(`/dashboard/workspace/${workspaceId}/project/${projectId}/board`),
    ]);
    const wikiRow = wiki.locator('.wiki-related-row[data-kind="task"]').filter({ hasText: title }).first();
    const boardRow = board.locator("[data-task-row-id]").filter({ hasText: title }).first();
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [820, 1180],
      [391, 844],
      [390, 844],
      [320, 844],
    ]) {
      for (const [surface, page, row] of [
        ["wiki", wiki, wikiRow],
        ["list", board, boardRow],
      ]) {
        await page.setViewportSize({ width, height });
        if (surface === "wiki" && width <= 390) await showCompactMaterials(page);
        await row.waitFor();
        await row.scrollIntoViewIfNeeded();
        if (surface === "wiki" && width > 390) {
          await page
            .locator(".wiki-materials-heading")
            .evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
        }
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await row.isVisible());
        await page.screenshot({ path: join(directory, `materials_${width}_${surface}.png`), animations: "disabled" });
      }
    }
  } finally {
    await Promise.all([wiki.close(), board.close()]);
  }
}
