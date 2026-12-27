/** Check the approved editor header and spacing on a disposable real host. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

/** Wait for responsive media/font updates before measuring a new viewport. */
async function settleLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

/** Require one icon-only mode group before the save action, on the same row. */
async function checkHeader(form, saveName) {
  const header = form.locator(":scope > .wiki-document-toolbar");
  const modes = header.locator(".wiki-editor-modes");
  assert.equal(await modes.count(), 1);
  const buttons = modes.locator("button");
  assert.equal(await buttons.count(), 2);
  for (const button of await buttons.all()) {
    assert.equal((await button.textContent()).trim(), "");
    assert.ok(await button.getAttribute("aria-label"));
  }
  const boxes = await header.evaluate((element, label) => {
    const group = element.querySelector(".wiki-editor-modes");
    const save = [...element.querySelectorAll("button")].find(
      (button) => (button.getAttribute("aria-label") ?? button.textContent.trim()) === label,
    );
    if (!group || !save) return null;
    const mode = group.getBoundingClientRect(),
      action = save.getBoundingClientRect();
    return {
      mode: { x: mode.x, y: mode.y, width: mode.width, height: mode.height },
      save: { x: action.x, y: action.y, width: action.width, height: action.height },
      viewport: innerWidth,
    };
  }, saveName);
  assert.ok(boxes);
  const { mode: modeBox, save: saveBox } = boxes;
  assert.ok(modeBox.width && saveBox.width);
  assert.ok(Math.abs(modeBox.y + modeBox.height / 2 - saveBox.y - saveBox.height / 2) < 1, JSON.stringify(boxes));
  assert.ok(modeBox.x + modeBox.width < saveBox.x, JSON.stringify(boxes));
  assert.equal(await form.locator(".wiki-panel-editor-field .wiki-editor-modes").count(), 0);
}

/** Read actual CSS layout, rather than asserting stylesheet spelling. */
async function checkSpacing(form, existing) {
  const editor = await form.locator(":scope > .wiki-editor, :scope > fieldset > .wiki-editor").boundingBox();
  const labels = await form
    .locator(":scope > .wiki-label-editor, :scope > fieldset > .wiki-label-editor")
    .boundingBox();
  assert.ok(editor && labels);
  assert.ok(Math.abs(editor.y - labels.y - labels.height - 16) < 1);
  if (existing) {
    const tasks = await form.locator(':scope > [data-material-kind="tasks"]').boundingBox();
    const files = await form.locator(':scope > [data-material-kind="attachments"]').boundingBox();
    assert.ok(tasks && files);
    assert.ok(Math.abs(files.y - tasks.y - tasks.height - 24) < 1);
  }
  assert.ok(await form.evaluate((element) => element.scrollWidth <= element.clientWidth));
}

export async function checkBrowserEditorModes({ login, api, url, options, fixture }) {
  const directory = process.env.WIKI_CHECK_RELATION_SCREENSHOTS;
  if (directory) await mkdir(directory, { recursive: true });
  const owner = await login("owner");
  try {
    await owner.goto(url + fixture.pageId);
    await owner.getByRole("button", { name: "New page", exact: true }).click();
    const form = owner.locator("form.wiki-panel-form");
    await form.getByRole("tab", { name: "Visual editor", exact: true }).waitFor();
    for (const theme of ["dark", "light"])
      for (const width of [1400, 390, 320]) {
        await owner.emulateMedia({ colorScheme: theme });
        await owner.evaluate((theme) => {
          document.documentElement.classList.toggle("dark", theme === "dark");
          document.documentElement.classList.toggle("light", theme === "light");
        }, theme);
        await owner.setViewportSize({ width, height: 900 });
        await settleLayout(owner);
        await checkHeader(form, "Save");
        const cancel = await form.getByRole("button", { name: "Cancel", exact: true }).boundingBox();
        const modes = await form.locator(".wiki-editor-modes").boundingBox();
        assert.ok(cancel && modes && Math.abs(cancel.y + cancel.height / 2 - modes.y - modes.height / 2) < 1);
        await checkSpacing(form, false);
        await form.getByRole("tab", { name: "Markdown source", exact: true }).click();
        await form.getByRole("textbox", { name: "Markdown source", exact: true }).waitFor();
        await form.getByRole("tab", { name: "Markdown source", exact: true }).press("ArrowLeft");
        assert.equal(
          await form.getByRole("tab", { name: "Visual editor", exact: true }).getAttribute("aria-selected"),
          "true",
        );
        if (directory && width === 390)
          await owner.screenshot({ path: join(directory, `new_390_${theme}.png`), fullPage: true });
      }
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    const result = await owner.request.post(
      api,
      options({ title: "Editor controls acceptance", content: "Keep the original source." }),
    );
    assert.equal(result.status(), 201);
    const page = await result.json();
    await owner.goto(url + page.id);
    await owner.getByRole("button", { name: "Edit", exact: true }).click();
    const live = owner.locator(".wiki-live-page");
    await live.locator('.wiki-editor-content[contenteditable="true"]').waitFor();
    for (const theme of ["dark", "light"])
      for (const width of [1400, 390, 320]) {
        await owner.evaluate((theme) => {
          document.documentElement.classList.toggle("dark", theme === "dark");
          document.documentElement.classList.toggle("light", theme === "light");
        }, theme);
        await owner.setViewportSize({ width, height: 900 });
        await settleLayout(owner);
        await checkHeader(live, "Done");
        await checkSpacing(live, true);
        const visualIcon = await live
          .getByRole("button", { name: "Visual editor", exact: true })
          .locator("svg")
          .getAttribute("class");
        const suggestIcon = await live
          .getByRole("button", { name: "Suggest changes", exact: true })
          .locator("svg")
          .getAttribute("class");
        assert.notEqual(visualIcon, suggestIcon);
        if (directory && width === 390)
          await owner.screenshot({ path: join(directory, `edit_390_${theme}.png`), fullPage: true });
      }
    await live.getByRole("button", { name: "Visual editor", exact: true }).focus();
    await live.getByRole("button", { name: "Visual editor", exact: true }).press("ArrowRight");
    const sourceMode = live.getByRole("button", { name: "Markdown source", exact: true });
    assert.ok(await sourceMode.evaluate((button) => document.activeElement === button));
    assert.equal(await form.count(), 0, "Moving focus must not flush the live session");
    await sourceMode.press("Enter");
    await form.getByRole("textbox", { name: "Markdown source", exact: true }).waitFor();
    await checkHeader(form, "Save");
    await checkSpacing(form, true);
    assert.equal(await form.getByRole("textbox", { name: "Markdown source", exact: true }).inputValue(), page.content);
    assert.equal((await (await owner.request.get(api + "/" + page.id)).json()).revision, page.revision);
    console.log(
      "PASS: icon-only header modes, manual keyboard switching, distinct suggestion icon, 16/24px spacing at desktop/390/320 in both themes and unchanged live-to-source content.",
    );
  } finally {
    await owner.context().close();
  }
}
