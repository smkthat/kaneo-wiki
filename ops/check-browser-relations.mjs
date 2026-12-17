import { checkBoardCss } from "./check-browser-board-css.mjs";
import { checkBrowserMaterials } from "./check-browser-materials.mjs";
import assert from "node:assert/strict";
import { captureMaterialsComparison } from "./capture-materials-comparison.mjs";

// A wide child can pass scrollWidth while its panel clips the last action.
function visibleWidth(element) {
  let left = 0,
    right = innerWidth;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowX === "visible") continue;
    const box = parent.getBoundingClientRect();
    left = Math.max(left, box.left + parent.clientLeft);
    right = Math.min(right, box.left + parent.clientLeft + parent.clientWidth);
  }
  const row = element.getBoundingClientRect();
  return (
    row.left >= left - 1 &&
    row.right <= right + 1 &&
    [...element.querySelectorAll("button, .wiki-entity-chip, .wiki-entity-initials")].every((item) => {
      const box = item.getBoundingClientRect();
      return box.left >= left - 1 && box.right <= right + 1;
    })
  );
}

// Compare visible text leaves instead of broad layout wrappers or the task hit overlay.
async function assertSubjectSeparation(row, width) {
  const result = await row.evaluate(el => {
    const title = el.querySelector(".wiki-related-title");
    const titleBox = title.getBoundingClientRect();
    const leaves = el.querySelectorAll(".wiki-related-progress .wiki-entity-chip-text, .wiki-related-progress button, .wiki-related-secondary .wiki-label-chip > span, .wiki-related-secondary .wiki-entity-chip-text, .wiki-related-due .wiki-entity-chip-text, .wiki-related-due time > span:not(.wiki-visually-hidden), .wiki-related-person .wiki-entity-initials, .wiki-related-actions button");
    const overlaps = [];
    for (const leaf of leaves) {
      const box = leaf.getBoundingClientRect();
      let left = box.left, right = box.right, top = box.top, bottom = box.bottom;
      for (let parent = leaf.parentElement; parent && parent !== el; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const clip = parent.getBoundingClientRect();
        if (style.overflowX !== "visible") {left = Math.max(left, clip.left); right = Math.min(right, clip.right);}
        if (style.overflowY !== "visible") {top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);}
      }
      if (right <= left || bottom <= top) continue;
      if (Math.min(titleBox.right,right)-Math.max(titleBox.left,left)>1 && Math.min(titleBox.bottom,bottom)-Math.max(titleBox.top,top)>1)
        overlaps.push({text:leaf.textContent,left,right,top,bottom});
    }
    return {title:{left:titleBox.left,right:titleBox.right,top:titleBox.top,bottom:titleBox.bottom},overlaps};
  });
  assert.deepEqual(result.overlaps, [], JSON.stringify({width,result}));
}

// Called only by the disposable host fixture, with signed-in synthetic accounts.
export async function checkBrowserRelations({
  owner,
  viewer,
  pageUrl,
  pagePath,
  taskId,
  projectId,
  workspaceId,
  options,
}) {
  const taskTitle = "Verify the Wiki release";
  const count = (client) =>
    client
      .locator(".wiki-related-row")
      .filter({
        has: client.getByRole("button", { name: taskTitle, exact: true }),
      })
      .locator(".wiki-related-progress button");
  const panel = owner.locator(".wiki-related-list:not(.wiki-panel-list)");
  await panel.locator(".wiki-related-title").filter({ hasText: taskTitle }).waitFor();
  const original = await (await owner.request.get(pagePath)).json();
  const attrs = { kind: "task", id: taskId };
  const samples = [];
  const baseTask = await (await owner.request.get("/api/task/" + taskId + "?view=board")).json();
  async function create(path, data) {
    const response = await owner.request.post("/api/" + path, options(data));
    assert.ok(response.ok(), "Create " + path + " returned " + response.status());
    return response.json();
  }
  const auth = await (await owner.request.get("/api/auth/get-session")).json();
  const definitions = await (await owner.request.get("/api/custom-field/project/" + projectId)).json();
  const field =
    definitions.find((item) => item.name === "Stage" && item.type === "text") ??
    (await create("custom-field", { projectId, name: "Stage", type: "text" }));
  const preferences = {
    visible: {
      ["custom:" + field.id]: true,
      sub: true,
      list: true,
      labels: true,
      person: true,
      due: true,
    },
  };
  const shared = "/api/plugins/wiki/projects/" + projectId + "/card-defaults";
  const previous = await (await owner.request.get(shared)).json();
  const preference = await owner.request.put(
    shared + "/task",
    options({ version: previous.task?.version ?? 0, preferences }),
  );
  assert.ok(preference.ok(), "Save synthetic task preferences: " + preference.status());
  for (const [title, priority, label, value] of [
    ["Check the release window", "medium", "Delivery", "B2"],
    ["Publish the field guide", "high", "Docs", "A1"],
    ["Review the handover checklist before the next release", "low", "Review", "C3"],
  ]) {
    const item = await create("task/" + projectId, {
      title,
      priority,
      status: title === "Publish the field guide" ? "planned" : baseTask.status,
      userId: auth.user.id,
      dueDate: "2026-12-24T00:00:00.000Z",
      description: "- [x] Prepare\n- [ ] Review",
      customFields: [{ fieldId: field.id, value }],
    });
    samples.push(item);
    await create("label", {
      name: label,
      color: "blue",
      workspaceId,
      taskId: item.id,
    });
    const child = await create("task/" + projectId, {
      title: "Verify " + value,
      priority: "low",
      status: baseTask.status,
      description: "Synthetic subtask",
    });
    await create("task-relation", {
      sourceTaskId: item.id,
      targetTaskId: child.id,
      relationType: "subtask",
    });
  }
  for (const item of samples.slice(0, 2)) {
    assert.ok(
      (
        await owner.request.put(
          `/api/plugins/wiki/projects/${projectId}/tasks/${item.id}/pages/${original.id}`,
          options({}),
        )
      ).ok(),
    );
  }
  const head = await (await owner.request.get(pagePath)).json();
  const source = [
    original.content,
    ...["wikiEntityMention", "wikiEntityInline"].map(
      (type) => ":::wiki " + JSON.stringify({ type: "paragraph", content: [{ type, attrs }] }),
    ),
    ":::wiki " +
      JSON.stringify({
        type: "paragraph",
        content: [
          { type: "text", text: "Open ", marks: [{ type: "wikiEntityLink", attrs }] },
          { type: "text", text: "CLI", marks: [{ type: "wikiEntityLink", attrs }, { type: "code" }] },
          { type: "text", text: " now", marks: [{ type: "wikiEntityLink", attrs }] },
        ],
      }),
    ...samples.slice(1).map(
      (item) =>
        ":::wiki " +
        JSON.stringify({
          type: "wikiEntityCard",
          attrs: { kind: "task", id: item.id },
        }),
    ),
  ].join("\n\n");
  assert.ok(
    (
      await owner.request.patch(
        pagePath,
        options({
          expectedRevision: head.revision,
          title: original.title,
          content: source,
        }),
      )
    ).ok(),
  );
  const targetResponse = await owner.request.post(pagePath.replace(/\/[^/]+$/, ""), options({
    title: "Employee guide", parentId: null,
    tagColors: [{name:"Onboarding", color:"#059669"}, {name:"Team", color:"#0284c7"}],
    content: "---\ntags: [Onboarding, Team]\n---\nSynthetic employee guide.",
  }));
  assert.equal(targetResponse.status(), 201);
  const target = await targetResponse.json();
  const targetUrl = `/dashboard/workspace/${workspaceId}/plugin/wiki/docs#project=${projectId}&page=${target.id}`;
  const linked = await owner.request.post(pagePath + "/documents", options({title: "Employee guide", url: targetUrl}));
  assert.equal(linked.status(), 201);
  const ordinaryTask = await create("task/" + projectId, {title: "Read the team note", description: "", status: baseTask.status, priority: "no-priority"});
  const ordinaryLink = await owner.request.put(`/api/plugins/wiki/projects/${projectId}/tasks/${ordinaryTask.id}/pages/${original.id}`, options({}));
  assert.ok(ordinaryLink.ok());
  const narrowTask = await create("task/" + projectId, {title:"Read the employee onboarding guide", description:"", status:baseTask.status, priority:"no-priority", dueDate:"2026-12-24T00:00:00.000Z", userId:auth.user.id});
  await create("label", {name:"Owner note", color:"blue", workspaceId, taskId:narrowTask.id});
  const narrowLink = await owner.request.put(`/api/plugins/wiki/projects/${projectId}/tasks/${narrowTask.id}/pages/${original.id}`, options({}));
  assert.ok(narrowLink.ok());
  await owner.addInitScript(() =>
    localStorage.setItem("user-preferences", JSON.stringify({ state: { theme: "dark" }, version: 0 })),
  );
  await owner.reload();
  await owner.waitForFunction(() =>
    [...document.querySelectorAll(".wiki-related-progress button")].some(
      (el) => el.textContent.trim() === "4",
    ),
  );
  const row = panel.locator(".wiki-related-row").filter({
    has: owner.getByRole("button", { name: taskTitle, exact: true }),
  });
  const pin = row.locator("button[aria-pressed]");
  assert.equal(await pin.getAttribute("aria-pressed"), "false");
  await pin.click();
  await row.locator("button[aria-pressed=true]").waitFor();
  await count(owner).filter({hasText: /^4$/}).waitFor();
  await checkBrowserMaterials(owner, pageUrl);
  const manual = panel.locator(".wiki-related-row").filter({
    has: owner.getByRole("button", { name: samples[0].title, exact: true }),
  });
  assert.equal(await manual.locator(".wiki-related-progress button").count(), 0);
  await manual.getByRole("button", { name: "Unlink " + samples[0].title, exact: true }).click();
  await manual.waitFor({ state: "detached" });
  const section = panel.locator("xpath=ancestor::section[1]");
  await section.getByRole("button", { name: "Link a task", exact: true }).click();
  await section.getByRole("combobox", { name: "Link a task", exact: true }).click();
  await owner.getByRole("option", { name: samples[0].title, exact: true }).click();
  await section.getByRole("button", { name: "Link", exact: true }).click();
  await manual.waitFor();
  assert.equal(await manual.locator(".wiki-related-progress button").count(), 0);
  const sampleRow = panel.locator(".wiki-related-row").filter({
    has: owner.getByRole("button", { name: samples[1].title, exact: true }),
  });
  await sampleRow.scrollIntoViewIfNeeded();
  await sampleRow.getByText("A1", { exact: true }).waitFor();
  await sampleRow.getByText("Docs", { exact: true }).waitFor();
  await owner.setViewportSize({ width: 1800, height: 900 });
  const full = owner.locator(".wiki-reader-fullscreen");
  await full.click();
  await owner.locator(".wiki-main[data-fullscreen]").waitFor();
  assert.ok((await panel.boundingBox()).width >= 761);
  const documentRow = owner.locator('.wiki-related-row[data-kind="document"]').filter({hasText: "Employee guide"});
  await documentRow.locator(".wiki-label-chip").filter({hasText: "Onboarding"}).waitFor();
  assert.equal(await documentRow.locator(".wiki-label-chip").count(), 2);
  assert.equal(await documentRow.locator("time").getAttribute("datetime"), target.updatedAt);
  const ordinaryRow = panel.locator(".wiki-related-row").filter({has: owner.getByRole("button", {name: ordinaryTask.title, exact:true})});
  const narrowRow = panel.locator(".wiki-related-row").filter({has:owner.getByRole("button",{name:narrowTask.title,exact:true})});
  await narrowRow.scrollIntoViewIfNeeded();
  await narrowRow.locator(".wiki-label-chip").waitFor();
  await checkBoardCss(owner, pageUrl, workspaceId, projectId, samples[0].id);
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS) {
    await captureMaterialsComparison(owner, pageUrl, workspaceId, projectId, samples[0].title);
    await panel.evaluate((el) => (el.style.width = "761px"));
  }
  for (const width of [294, 320, 360, 480, 481, 565, 566, 567, 649, 650, 651, 660, 760, 761]) {
    await panel.evaluate((el, w) => (el.style.width = w + "px"), width);
    await sampleRow.scrollIntoViewIfNeeded();
    await documentRow.locator("xpath=ancestor::ul[1]").evaluate((el, w) => (el.style.width = w + "px"), width);
    for (const compactRow of [ordinaryRow, documentRow]) {
      const compact = await compactRow.evaluate(el => {
        const box = el.getBoundingClientRect();
        const first = el.querySelector(".wiki-related-leading .wiki-entity-chip, .wiki-related-title").getBoundingClientRect();
        return {height: box.height, inset: first.left-box.left, fits:el.scrollWidth <= el.clientWidth, display:getComputedStyle(el).display};
      });
      assert.equal(compact.height, 40, JSON.stringify({width,compact}));
      assert.equal(compact.inset, 23, JSON.stringify({width,compact}));
      assert.equal(compact.display, "flex");
      assert.ok(compact.fits);
      assert.ok(await compactRow.locator(".wiki-related-actions button").last().isVisible());
    }
    const narrow = await narrowRow.evaluate(el => {
      const a = el.querySelector(".wiki-related-title").getBoundingClientRect();
      const b = el.querySelector(".wiki-related-due").getBoundingClientRect();
      return {title:a.width,wrap:a.bottom<=b.top,display:getComputedStyle(el).display,fits:el.scrollWidth<=el.clientWidth};
    });
    assert.ok(narrow.title >= 144 && narrow.fits, JSON.stringify({width,narrow}));
    assert.equal(narrow.display, width <= 480 ? "grid" : "flex");
    if (width <= 480) assert.ok(narrow.wrap);
    assert.ok(await narrowRow.locator(".wiki-related-actions button").last().isVisible());
    for (const measuredRow of [sampleRow, ordinaryRow, narrowRow, documentRow])
      await assertSubjectSeparation(measuredRow, width);
    assert.ok(await sampleRow.evaluate(visibleWidth), "Row clipped at " + width + "px");
    const geometry = await sampleRow.evaluate((el) => {
      const title = el.querySelector(".wiki-related-title"),
        fields = el.querySelector(".wiki-related-due");
      const a = title.getBoundingClientRect(),
        b = fields.getBoundingClientRect();
      return {
        title: a.width,
        fits: el.scrollWidth <= el.clientWidth,
        wrap: a.bottom <= b.top,
        full: title.scrollWidth <= title.clientWidth,
        display: getComputedStyle(el).display,
      };
    });
    assert.ok(geometry.title >= 144 && geometry.fits, JSON.stringify({ width, geometry }));
    if (width <= 650) assert.ok(geometry.wrap, JSON.stringify({ width, geometry }));
    assert.equal(geometry.display, width <= 650 ? "grid" : "flex");
    if (width === 566) {
      assert.ok(geometry.full);
      if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
        await panel.screenshot({
          path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/06_product_en_566.png",
        });
      for (const sample of samples) {
        const title = panel.getByRole("button", {
          name: sample.title,
          exact: true,
        });
        await title.waitFor();
        assert.ok(await title.evaluate((el) => el.scrollWidth <= el.clientWidth), sample.title);
      }
    }
  }
  await panel.evaluate((el) => el.style.removeProperty("width"));
  await documentRow.locator("xpath=ancestor::ul[1]").evaluate((el) => el.style.removeProperty("width"));
  await count(owner).click();
  await owner.locator(".wiki-task-finder").getByText("1 of 4").waitFor();
  await owner.keyboard.press("Escape");
  await owner.locator(".wiki-task-finder").waitFor({ state: "detached" });
  await owner.locator(".wiki-main[data-fullscreen]").waitFor();
  await full.click();
  await owner.locator(".wiki-main[data-fullscreen]").waitFor({ state: "detached" });
  const compareWidth = Math.floor((await panel.boundingBox()).width);
  // Compare the same synthetic task on the pinned host's native List surface.
  await owner.goto(`/dashboard/workspace/${workspaceId}/project/${projectId}/backlog`);
  const native = owner.locator(`[data-task-id="${samples[1].id}"]`).first();
  await native.getByText(samples[1].title, { exact: true }).waitFor();
  await native.evaluate((el, w) => (el.style.width = w + "px"), compareWidth);
  await native.getByText("A1", { exact: true }).waitFor();
  await native.getByText("Docs", { exact: true }).waitFor();
  await native.scrollIntoViewIfNeeded();
  await owner.evaluate(() => document.fonts.ready);
  await owner.waitForFunction((id) => {
    const row = document.querySelector('[data-task-id="' + id + '"]');
    if (!row) return false;
    const rect = row.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit && row.contains(hit) && row.checkVisibility({ opacityProperty: true });
  }, samples[1].id);
  assert.ok(await native.evaluate(visibleWidth), "Native row clipped");
  const nativeBox = await native.boundingBox();
  assert.ok(nativeBox && nativeBox.height >= 36);
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
    await native.screenshot({
      path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/08_product_native_row.png",
      animations: "disabled",
    });
  await owner.goto(pageUrl);
  await sampleRow.waitFor();
  // The article keeps its natural panel width on re-entry.
  await sampleRow.scrollIntoViewIfNeeded();
  await sampleRow.getByText("A1", { exact: true }).waitFor();
  assert.ok(await sampleRow.evaluate(visibleWidth), "Natural Wiki row clipped");
  assert.ok(Math.abs((await sampleRow.boundingBox()).width - nativeBox.width) <= 1);
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
    await sampleRow.screenshot({
      path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/09_product_wiki_row.png",
    });
  await panel.evaluate((el) => el.style.removeProperty("width"));
  await count(owner).focus();
  await owner.keyboard.press("Enter");
  const finder = owner.locator(".wiki-task-finder");
  await finder.getByText("1 of 4").waitFor();
  await finder.getByRole("button", { name: "Previous occurrence" }).click();
  await finder.getByText("4 of 4").waitFor();
  assert.equal((await owner.locator(".wiki-task-match").allTextContents()).join(""), "Open CLI now");
  await finder.getByRole("button", { name: "Next occurrence" }).click();
  await finder.getByText("1 of 4").waitFor();
  assert.equal(await owner.locator(".wiki-task-match").count(), 1);
  await owner.keyboard.press("Escape");
  await finder.waitFor({ state: "detached" });
  assert.ok(await count(owner).evaluate((el) => el === document.activeElement));
  // Preferences belong to this fresh disposable account and isolated browser context.
  assert.ok((await viewer.request.post("/api/auth/update-user", options({ locale: "ru-RU" }))).ok());
  await viewer.addInitScript(() =>
    localStorage.setItem("user-preferences", JSON.stringify({ state: { theme: "light" }, version: 0 })),
  );
  await viewer.goto(pageUrl + "&task=" + encodeURIComponent(taskId));
  await viewer.locator(".wiki-task-finder").getByText("1 из 4").waitFor();
  assert.equal(await viewer.locator("html").getAttribute("lang"), "ru-RU");
  assert.equal(await viewer.locator("html.dark").count(), 0);
  assert.ok(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
    await viewer.screenshot({
      path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/07_product_ru_reader.png",
    });
  assert.equal(await owner.locator("html.dark").count(), 1);
  assert.equal(await viewer.locator(".wiki-related-actions button[aria-pressed]").count(), 0);
  await viewer.keyboard.press("Escape");
  for (const width of [320, 390]) {
    await viewer.setViewportSize({ width, height: 900 });
    assert.ok(await viewer.evaluate(() => navigator.maxTouchPoints > 0 && document.documentElement.scrollWidth <= innerWidth));
    await count(viewer).tap();
    const touchFinder = viewer.locator(".wiki-task-finder");
    await touchFinder.getByText("1 из 4").waitFor();
    if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
      await viewer.screenshot({path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/touch_ru_" + width + ".png"});
    await touchFinder.getByRole("button").last().tap();
    await touchFinder.waitFor({ state: "detached" });
  }
  await viewer.setViewportSize({ width: 1100, height: 900 });
  const readerList = viewer.locator(".wiki-related-list:not(.wiki-panel-list)");
  await readerList.evaluate((el) => (el.style.width = "566px"));
  for (const sample of samples) {
    const readerTitle = readerList.getByRole("button", { name: sample.title, exact: true });
    await readerTitle.waitFor();
    assert.ok(await readerTitle.evaluate((el) => el.scrollWidth <= el.clientWidth), sample.title);
  }
  if (process.env.WIKI_CHECK_RELATION_SCREENSHOTS)
    await readerList.screenshot({
      path: process.env.WIKI_CHECK_RELATION_SCREENSHOTS + "/10_product_ru_566.png",
    });
  await readerList.evaluate((el) => el.style.removeProperty("width"));
  await viewer.setViewportSize({ width: 390, height: 900 });
  const reverse = await viewer.request.get(
    `/api/plugins/wiki/projects/${projectId}/tasks/${taskId}/related-pages?expectedWorkspaceId=${encodeURIComponent(workspaceId)}`,
  );
  assert.ok(reverse.ok());
  assert.ok(
    (await reverse.json()).items.some(
      (item) => item.id === original.id && item.manual && item.count === 4,
    ),
  );
  for (const [client, touch] of [[owner, false], [viewer, true]]) {
    const target = client.locator(".wiki-related-row").filter({
      has: client.getByRole("button", {name:samples[1].title, exact:true}),
    });
    const chip = touch ? target.getByText("1/2", { exact: true }) : target.getByText("Docs", { exact: true });
    await chip.scrollIntoViewIfNeeded();
    const box = await chip.boundingBox();
    assert.ok(box);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (touch) await client.touchscreen.tap(x,y);
    else await client.mouse.click(x,y);
    await client.locator(".wiki-task-panel .wiki-linked-page").getByText(original.title, {exact:true}).waitFor();
    await client.goto(pageUrl);
    await client.reload();
    await target.waitFor();
  }
  await pin.click();
  await row.locator("button[aria-pressed=false]").waitFor();
  await count(owner).filter({hasText: /^4$/}).waitFor();
  await row.getByRole("button", { name: taskTitle, exact: true }).click();
  const linkedPage = owner.locator(`.wiki-task-panel a.wiki-linked-page[href="${pageUrl}"]`);
  await linkedPage.waitFor();
  await linkedPage.getByText(original.title, {exact:true}).waitFor();
  assert.equal(await linkedPage.getAttribute("href"), pageUrl);
  const match = linkedPage.locator("..").locator(".wiki-related-page-count");
  await match.filter({hasText: /^4$/}).waitFor();
  await match.click();
  await finder.getByText("1 of 4").waitFor();
  await owner.keyboard.press("Escape");
  await finder.waitFor({ state: "detached" });
}
