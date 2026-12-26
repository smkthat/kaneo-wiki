/** Verify label permissions, filtering and keyboard navigation on the host. */
import assert from "node:assert/strict";

/** Follow native Tab order out of the suggestions without forcing focus past them. */
async function checkDrawerTabOrder(page) {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 820 });
  const pages = page.getByRole("button", { name: "Pages", exact: true });
  const drawer = page.getByRole("dialog", { name: "Pages", exact: true });
  const expectFocus = (target) => target.and(page.locator(":focus")).waitFor({ state: "attached", timeout: 2000 });
  try {
    await pages.press("Enter");
    const search = drawer.getByRole("searchbox");
    await search.focus();
    const options = drawer.locator(".wiki-label-options button:enabled");
    const tree = drawer.locator(".wiki-tree");
    const reset = drawer.getByRole("button", { name: "Reset filters", exact: true });
    for (const key of ["Escape", "Enter"]) {
      await options.first().waitFor();
      await page.keyboard.press("Tab");
      await expectFocus(options.first());
      await page.keyboard.press(key);
      await expectFocus(search);
      if (key === "Enter") {
        await reset.waitFor();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Tab");
        await expectFocus(reset);
        await page.keyboard.press("Enter");
        await reset.waitFor({ state: "hidden" });
        await expectFocus(search);
      }
      await options.first().waitFor({ state: "hidden" });
      await page.keyboard.press("Tab");
      await tree.locator(":focus").waitFor({ state: "attached", timeout: 2000 });
      await page.keyboard.press("Shift+Tab");
      await expectFocus(search);
    }
    await options.first().waitFor();
    for (const option of await options.all()) {
      await page.keyboard.press("Tab");
      await expectFocus(option);
    }
    await page.keyboard.press("Tab");
    await tree.locator(":focus").waitFor({ state: "attached", timeout: 2000 });
    await drawer.locator(".wiki-label-options").waitFor({ state: "hidden" });
    const limit = await tree.locator("a, button").count();
    for (let i = 0; i < limit && (await tree.locator(":focus").count()); i++) await page.keyboard.press("Tab");
    await expectFocus(drawer.locator(".wiki-sidebar-trash"));
    await page.keyboard.press("Tab");
    await drawer.and(page.locator(":focus-within")).waitFor({ state: "attached", timeout: 2000 });
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    await expectFocus(pages);
  } finally {
    if (viewport) await page.setViewportSize(viewport);
  }
}

async function checkSearchLayout(page, anyName, allName, resetName) {
  const panel = page.locator(".wiki-label-search");
  const field = panel.locator(".wiki-label-field");
  const search = panel.getByRole("searchbox");
  // Exercise the narrow sidebar even when the host restores a wider preference.
  const narrow = await page.addStyleTag({ content: ".wiki-label-search { max-inline-size: 215px }" });
  try {
    const icon = await field.locator("svg").boundingBox();
    const input = await search.boundingBox();
    assert.ok(icon && input);
    assert.ok(
      Math.abs(icon.y + icon.height / 2 - input.y - input.height / 2) <= 1,
      "The empty search icon and input must share a row",
    );
    assert.ok(
      await search.evaluate((el) => {
        const field = el.closest(".wiki-label-field");
        for (let node = el; node !== field; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (parseFloat(style.borderTopWidth) || style.boxShadow !== "none") return false;
        }
        return parseFloat(getComputedStyle(field).borderTopWidth) > 0;
      }),
      "The combined field must have a single frame",
    );
    await search.focus();
    await search.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.ok(
      await search.evaluate(
        (el) =>
          document.activeElement === el && getComputedStyle(el.closest(".wiki-label-field")).outlineStyle !== "none",
      ),
      "Keyboard focus must highlight the combined field",
    );

    for (const tag of ["C#", "Empty fixture"]) {
      await search.click();
      await panel.locator(".wiki-label-options").getByRole("button", { name: tag, exact: true }).click();
    }
    await search.fill("Release");
    await search.press("Escape");
    const any = panel.getByRole("button", { name: anyName, exact: true });
    const all = panel.getByRole("button", { name: allName, exact: true });
    const reset = panel.getByRole("button", { name: resetName, exact: true });
    const background = (button) => button.evaluate((el) => getComputedStyle(el).backgroundColor);
    const selected = await background(any);
    const idle = await background(all);
    assert.notEqual(selected, idle, "The active matching mode must be visible");
    assert.equal(await any.getAttribute("aria-pressed"), "true");
    assert.equal(await all.getAttribute("aria-pressed"), "false");
    const a = await any.boundingBox(),
      b = await all.boundingBox(),
      r = await reset.boundingBox();
    const frame = await field.boundingBox();
    assert.ok(a && b && r && frame);
    assert.ok(a.y >= frame.y + frame.height && Math.abs(a.y - b.y) <= 1);
    assert.ok(r.y >= b.y + b.height || r.x >= b.x + b.width + 4, "Reset needs its own space");
    assert.ok(r.x + r.width <= frame.x + frame.width + 1);
    await all.click();
    assert.equal(await all.getAttribute("aria-pressed"), "true");
    assert.equal(await any.getAttribute("aria-pressed"), "false");
    assert.equal(await background(all), selected);
    assert.equal(await background(any), idle);
    assert.equal(await search.inputValue(), "Release");
    if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS) {
      const language = await page.locator("html").getAttribute("lang");
      assert.ok(language);
      await panel.screenshot({
        path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/13_search_" + language.split("-")[0] + ".png",
      });
    }
    await reset.click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await field.getByRole("button").count(), 0);
  } finally {
    await narrow.evaluate((el) => el.remove());
  }
}

/** Exercise owner and reader paths in a disposable project. */
export async function checkBrowserLabels(owner, viewer, workspaceId) {
  const trigger = owner.getByRole("button", { name: "Edit labels", exact: true });
  const field = owner.locator(".wiki-label-picker input");
  const countButton = owner
    .locator(".wiki-related-row")
    .filter({
      has: owner.getByRole("button", { name: "Verify the Wiki release", exact: true }),
    })
    .locator(".wiki-related-progress button");
  await countButton.click();
  const finder = owner.locator(".wiki-task-finder");
  await finder.waitFor();
  await trigger.click();
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS) {
    await owner.locator(".wiki-label-picker [role=option]").first().waitFor();
    await owner.screenshot({
      path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/page_label_picker.png",
      animations: "disabled",
    });
  }
  await field.fill("Temporary label");
  await field.press("Enter");
  await owner.locator("dialog[open]").waitFor();
  await owner.keyboard.press("Escape");
  await owner.locator("dialog[open]").waitFor({ state: "detached" });
  await finder.waitFor();
  assert.ok(await field.evaluate((el) => el === document.activeElement));
  await owner.keyboard.press("Escape");
  await finder.waitFor();
  assert.ok(await trigger.evaluate((el) => el === document.activeElement));
  await owner.keyboard.press("Escape");
  await finder.waitFor({ state: "detached" });
  assert.ok(await countButton.evaluate((el) => el === document.activeElement));
  await trigger.click();
  await field.fill("C");
  await field.press("Escape");
  const fieldChoices = owner.locator(".wiki-label-picker-options");
  await fieldChoices.waitFor({ state: "hidden" });
  await trigger.click();
  assert.equal(await field.inputValue(), "C");
  await fieldChoices.waitFor({ state: "attached" });
  await field.press("Escape");
  await trigger.click();
  await field.press("End");
  await field.pressSequentially("#");
  await fieldChoices.waitFor({ state: "attached" });
  await field.press("Enter");
  const create = owner.locator("dialog[open]");
  assert.equal(await create.locator(".wiki-label-colors button").count(), 13);
  await create.getByRole("button", { name: "Ocean", exact: true }).click();
  await create.getByRole("button", { name: "Save", exact: true }).click();
  await owner.getByRole("button", { name: "Done", exact: true }).click();
  await owner.locator(".wiki-labels").getByText("C#", { exact: true }).waitFor();
  await viewer.locator(".wiki-labels").getByText("C#", { exact: true }).waitFor();
  assert.equal(await viewer.locator(".wiki-label-editor").count(), 0);
  await owner.locator(".wiki-card-settings-link").click();
  await owner.locator(".wiki-card-nav").getByRole("button", { name: "Labels", exact: true }).click();
  const directory = owner.locator(".wiki-label-directory");
  await directory.getByRole("button", { name: "Add…", exact: true }).click();
  const custom = owner.getByRole("dialog");
  await custom.getByRole("textbox", { name: "Labels" }).fill("Empty fixture");
  await custom.locator('input[type="color"]').fill("#345678");
  await custom.getByRole("button", { name: "Save", exact: true }).click();
  const empty = owner.getByRole("button", { name: "Pages with Empty fixture (0)", exact: true });
  await empty.click();
  await owner.getByRole("dialog").locator("p").filter({ hasText: "No" }).waitFor();
  await owner.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await owner.getByRole("dialog").waitFor({ state: "hidden" });
  await owner.waitForFunction((el) => document.activeElement === el, await empty.elementHandle());
  const dot = directory.locator(".wiki-label-chip").filter({ hasText: "Empty fixture" }).locator("i");
  assert.equal(await dot.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(52, 86, 120)");
  const count = owner.getByRole("button", { name: "Pages with C# (1)", exact: true });
  await count.focus();
  await count.press("Enter");
  await owner.getByRole("dialog").getByRole("link", { name: "Release handbook" }).waitFor();
  await owner.keyboard.press("Escape");
  await owner.getByRole("dialog").waitFor({ state: "hidden" });
  await owner.waitForFunction((el) => document.activeElement === el, await count.elementHandle());
  await count.press("Space");
  await owner.getByRole("dialog").getByRole("link", { name: "Release handbook" }).click();
  await owner.waitForFunction(() => document.activeElement?.id === "wiki-page-heading");
  const search = owner.locator('[name="wiki-search"]');
  await search.fill("C");
  await search.press("Escape");
  assert.equal(await search.inputValue(), "C");
  const searchChoices = owner.locator(".wiki-label-search .wiki-label-options");
  await searchChoices.waitFor({ state: "hidden" });
  await search.click();
  await searchChoices.waitFor({ state: "attached" });
  await search.press("Escape");
  await search.press("End");
  await search.pressSequentially("#");
  await searchChoices.waitFor({ state: "attached" });
  await search.press("Enter");
  await owner.locator(".wiki-search-result").getByText("Release handbook").waitFor();
  await owner.getByRole("button", { name: "Reset filters" }).click();
  await checkSearchLayout(owner, "Any", "All", "Reset filters");
  await checkDrawerTabOrder(owner);
  const article = new URL(viewer.url());
  const ids = new URLSearchParams(article.hash.slice(1));
  const projectApi = "/api/plugins/wiki/projects/" + ids.get("project");
  const articleApi = projectApi + "/pages/" + ids.get("page");
  await viewer.setViewportSize({ width: 1400, height: 900 });
  await checkSearchLayout(viewer, "Любой", "Все", "Сбросить фильтры");
  const filter = viewer.locator('[name="wiki-search"]');
  await filter.fill("C#");
  await filter.press("Enter");
  await viewer.locator(".wiki-search-result").getByText("Release handbook").waitFor();
  await viewer.locator(".wiki-card-settings-link").click();
  await viewer.locator(".wiki-card-nav").getByRole("button", { name: "Метки", exact: true }).click();
  await viewer.getByRole("button", { name: "Страницы с меткой «C#» (1)", exact: true }).click();
  await viewer.locator("dialog").getByRole("link", { name: "Release handbook", exact: true }).waitFor();
  await owner.getByRole("button", { name: "Edit", exact: true }).click();
  await owner.getByRole("button", { name: "Edit labels", exact: true }).click();
  await owner.getByRole("option", { name: "C#", exact: true }).click();
  await owner.keyboard.press("Escape");
  await owner.getByRole("button", { name: "Done", exact: true }).click();
  await viewer.locator("dialog a").waitFor({ state: "detached" });
  await viewer.locator(".wiki-search-result").waitFor({ state: "detached" });
  await viewer.locator('[aria-label="Страницы с меткой «C#» (0)"]').waitFor({ state: "attached" });
  const session = await viewer.request.get("/api/auth/get-session");
  assert.ok(session.ok());
  const { user } = await session.json();
  const membership = `/api/workspace/${workspaceId}/members/${user.id}/project-access`;
  const grant = async (projectIds) => {
    const changed = await owner.request.put(membership, {
      headers: { origin: article.origin },
      data: { projectAccess: "selected", projectIds },
    });
    assert.ok(changed.ok(), `Updating fixture membership returned ${changed.status()}`);
  };
  const settingsUrl = viewer.url();
  const projectListed = async () => {
    const response = await viewer.request.get("/api/project?workspaceId=" + encodeURIComponent(workspaceId));
    assert.ok(response.ok());
    return (await response.json()).some((project) => project.id === ids.get("project"));
  };
  await grant([]);
  try {
    assert.equal(await projectListed(), false);
    for (const path of [projectApi + "/access", articleApi])
      assert.ok([403, 404].includes((await viewer.request.get(path)).status()));
    // The access poll runs every 30 seconds; wait for its result on the open page.
    await viewer.locator(".wiki-label-directory").waitFor({ state: "detached", timeout: 45_000 });
    assert.equal(
      await viewer.locator("dialog[open], .wiki-tree-link, .wiki-label-search, .wiki-work-panel").count(),
      0,
    );
  } finally {
    await grant([ids.get("project")]);
  }
  assert.ok((await viewer.request.get(projectApi + "/access")).ok());
  assert.equal(await projectListed(), true);
  await viewer.locator(".wiki-label-search").waitFor({ state: "attached" });
  assert.equal(viewer.url(), settingsUrl);
  await viewer.setViewportSize({ width: 390, height: 900 });
  console.log(
    "PASS: label palette, read-only badges, keyboard search, focus return and recovery after project access was revoked and restored.",
  );
}
