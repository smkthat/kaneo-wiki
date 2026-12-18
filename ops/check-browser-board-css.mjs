import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Compare native rows on the same host, with identical tasks, preferences and DOM.
const wikiCss = "/api/plugins/wiki/assets/index.css";
function measureRows() {
  const properties = [
    "display",
    "position",
    "fontFamily",
    "fontSize",
    "lineHeight",
    "padding",
    "gap",
    "whiteSpace",
    "flexWrap",
    "flexBasis",
    "overflow",
    "textOverflow",
  ];
  return [...document.querySelectorAll("[data-task-row-id]")].map((row) =>
    [row, ...row.querySelectorAll("*")].map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return [node.tagName, x, y, width, height, ...properties.map((key) => style[key])];
    }),
  );
}
async function switchSheet(page, disabled) {
  await page.evaluate(
    async ({ path, disabled }) => {
      const sheet = [...document.styleSheets].find((entry) => entry.href && new URL(entry.href).pathname === path);
      if (!sheet || ![...sheet.cssRules].some((rule) => rule.cssText.includes(".wiki-related-row")))
        throw Error("Missing packaged Wiki stylesheet");
      sheet.disabled = disabled;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const transitions = document
        .getAnimations()
        .filter(
          (animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime < 1500,
        );
      await Promise.all(transitions.map((animation) => animation.finished.catch(() => {})));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },
    { path: wikiCss, disabled },
  );
}
export async function checkBoardCss(owner, pageUrl, workspaceId, projectId, taskId) {
  const page = await owner.context().newPage();
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  const results = [];
  try {
    const path = `/dashboard/workspace/${workspaceId}/project/${projectId}/board`;
    const response = await page.request.get("/api/project/" + projectId);
    assert.ok(response.ok());
    const { name } = await response.json();
    await page.addInitScript(() =>
      localStorage.setItem(
        "user-preferences",
        JSON.stringify({ state: { theme: "dark", viewMode: "list" }, version: 0 }),
      ),
    );
    const task = page.locator(`[data-task-row-id][data-task-id="${taskId}"]`).first();
    for (const navigation of ["direct", "from_wiki"]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      if (navigation === "direct") await page.goto(path);
      else {
        await page.goto(pageUrl);
        await page.locator(".wiki-materials-heading").waitFor();
        await page.getByRole("button", { name, exact: true }).click();
      }
      await task.waitFor();
      await page.waitForURL((url) => url.pathname === path);
      await page.waitForFunction(
        (path) => [...document.styleSheets].some((sheet) => sheet.href && new URL(sheet.href).pathname === path),
        wikiCss,
      );
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      for (const [width, height] of [
        [320, 844],
        [390, 844],
        [820, 1180],
        [1440, 900],
        [1920, 1080],
      ]) {
        await page.setViewportSize({ width, height });
        await task.scrollIntoViewIfNeeded();
        await switchSheet(page, false);
        const before = await page.evaluate(measureRows);
        const enabled = await task.screenshot({ animations: "disabled" });
        let withCss;
        if (directory && navigation === "from_wiki" && width === 390)
          withCss = await page.screenshot({ animations: "disabled" });
        await switchSheet(page, true);
        const after = await page.evaluate(measureRows);
        assert.ok(
          JSON.stringify(after) === JSON.stringify(before),
          `Native row metrics differ at ${width}px (${navigation})`,
        );
        const disabled = await task.screenshot({ animations: "disabled" });
        assert.ok(enabled.equals(disabled), `Wiki CSS changed visible target row at ${width}px (${navigation})`);
        if (withCss) {
          const withoutCss = await page.screenshot({ animations: "disabled" });
          assert.ok(withCss.equals(withoutCss), "The 390px board differs after disabling Wiki styles");
          await writeFile(join(directory, "board_390_wiki_css_on.png"), withCss);
          await writeFile(join(directory, "board_390_wiki_css_off.png"), withoutCss);
        }
        results.push({
          navigation,
          width,
          rows: before.length,
          elements: before.reduce((n, els) => n + els.length, 0),
          sameGeometry: true,
          sameRowPixels: true,
        });
        await switchSheet(page, false);
      }
    }
    if (directory) await writeFile(join(directory, "board_css_check.json"), JSON.stringify(results, null, 2) + "\n");
    console.log(
      "PASS: Native board row geometry and pixels match with Wiki CSS enabled and disabled on five viewports, direct and after Wiki navigation.",
    );
  } finally {
    await page.close();
  }
}
