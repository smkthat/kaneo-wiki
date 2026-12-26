// @vitest-environment jsdom
/** Exercise manual draft retention, revision checks and material changes through the editor. */
import {
  api,
  button,
  click,
  client,
  file,
  host,
  inlineFileMarkdown,
  initial,
  key,
  render,
  root,
  scope,
  state,
  until,
} from "./material-history-fixture.js";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { stubDomMethods } from "./stub-dom-methods.js";
import * as Y from "yjs";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH, type WikiPage } from "../src/contracts.js";
import { encode } from "../src/web/lib/live/session.js";
import { hasDraft, PageForm } from "../src/web/components/editor/page-form.js";
import { translations } from "../src/web/translations.js";

function emptySession() {
  const room = new Y.Doc();
  const session = {
    generation: "room",
    peers: [],
    update: encode(Y.encodeStateAsUpdate(room)),
    vector: encode(Y.encodeStateVector(room)),
  };
  room.destroy();
  return session;
}
/** Edit the controlled title through the same input event as typing. */
async function changeTitle(value: string) {
  const title = host.querySelector<HTMLInputElement>("input[aria-required]");
  if (!title) throw new Error("Missing title field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(title, value);
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("keeps a rejected new draft bound to its original workspace", async () => {
  const onSave = vi.fn();
  api.post.mockRejectedValueOnce(Object.assign(new Error("Moved"), { status: 404 }));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <PageForm
          scope={{ ...scope, workspaceId: "source & team" }}
          formKey={host.id}
          parentId={null}
          guard={{ current: null }}
          onLeave={vi.fn()}
          onCancel={vi.fn()}
          onSave={onSave}
        />
      </QueryClientProvider>,
    ),
  );
  await changeTitle("New draft");
  await click("Save");
  await until(() => !!host.querySelector('[role="alert"]'));
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages?expectedWorkspaceId=source+%26+team", {
    parentId: null,
    title: "New draft",
    content: "",
  });
  expect(onSave).not.toHaveBeenCalled();
  expect(hasDraft(scope.userId, host.id)).toBe(true);
});

it.each(["en-US", "ru-RU"] as const)("shows the latest retry error after conflict in %s", async (locale) => {
  state.locale = locale;
  const messages = translations[locale];
  const path = "/projects/p/pages/one?expectedWorkspaceId=w";
  const get = api.get.getMockImplementation();
  api.get.mockImplementation((url: string) => (url === path ? Promise.reject(new Error("Offline")) : get?.(url)));
  api.patch
    .mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }))
    .mockRejectedValueOnce(new Error("Network"));
  await render(true);
  await changeTitle("Retry");
  await click(messages.save);
  await until(() => host.querySelector('[role="alert"]')?.textContent === messages.conflict);
  await click(messages.save);
  await until(() => host.querySelector('[role="alert"]')?.textContent === messages.saveError);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  await click(messages.save);
  await until(() => !hasDraft(scope.userId, host.id));
  const attempt = [path, { title: "Retry", content: initial.content, expectedRevision: initial.revision }];
  expect(api.patch.mock.calls).toEqual([attempt, attempt, attempt]);
});

it("keeps the original revision after a failed conflict reload until explicit review and save", async () => {
  const path = "/projects/p/pages/one?expectedWorkspaceId=w";
  const latest = { ...initial, revision: 3, content: "Remote body" };
  const get = api.get.getMockImplementation();
  let reloads = 0;
  api.get.mockImplementation(async (url: string) => {
    if (url !== path) return get?.(url);
    if (++reloads === 1) throw new Error("Offline");
    return latest;
  });
  const conflict = Object.assign(new Error("Conflict"), { status: 409 });
  api.patch.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
  await render(true);
  await changeTitle("Local title");
  await click("Save");
  await until(() => host.querySelector('[role="alert"]')?.textContent === translations["en-US"].conflict);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(button("Save")?.disabled).toBe(false);
  expect(button("Review draft against revision")).toBeUndefined();
  await click("Save");
  await until(() => !!button("Review draft against revision 3"));
  const original = { title: "Local title", content: initial.content, expectedRevision: 2 };
  expect(api.patch.mock.calls).toEqual([
    [path, original],
    [path, original],
  ]);
  expect(button("Save")?.disabled).toBe(true);
  await click("Review draft against revision 3");
  expect(button("Remote body")).toBeTruthy();
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(api.patch).toHaveBeenCalledTimes(2);
  await click("Save");
  await until(() => !hasDraft(scope.userId, host.id));
  expect(api.patch).toHaveBeenNthCalledWith(3, path, {
    title: "Local title",
    content: latest.content,
    expectedRevision: 3,
  });
});

it("clears a draft after review confirms a lost response had already saved its only link", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  state.page = { ...initial, content: "" };
  client.setQueryData(key, state.page);
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    path === "/projects/p/pages/one?expectedWorkspaceId=w"
      ? { ...initial, content: inlineFileMarkdown, revision: 3 }
      : get?.(path),
  );
  api.patch
    .mockRejectedValueOnce(new Error("Connection lost"))
    .mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }));
  await render(true);
  expect(document.activeElement).toBe(host.querySelector("input[aria-required]"));
  await click("Insert link");
  await click("Save");
  await until(() => host.querySelector('[role="alert"]')?.textContent === translations["en-US"].saveError);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  await click("Save");
  await click("Review draft against revision 3");
  expect(hasDraft(scope.userId, host.id)).toBe(false);
  expect(api.patch).toHaveBeenCalledTimes(2);
  expect(api.patch.mock.calls[0]?.[1]).toMatchObject({ content: inlineFileMarkdown, expectedRevision: 2 });
});

it("rejects empty or oversized drafts and accepts the exact Unicode limits", async () => {
  await render(true);
  await changeTitle("   ");
  await click("Save");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(translations["en-US"].titleRequired);
  const title = "🌱".repeat(MAX_TITLE_LENGTH);
  await changeTitle(title + "x");
  await click("Save");
  expect(host.querySelector("input[aria-required]")?.getAttribute("aria-invalid")).toBe("true");
  await changeTitle(" " + title + " ");
  const content = "x".repeat(MAX_CONTENT_LENGTH - 1) + "🌱";
  state.editedSource = content + "y";
  await click("Initial");
  await click("Save");
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(api.patch).not.toHaveBeenCalled();
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  state.editedSource = content;
  await click("🌱y");
  await click("Save");
  expect(api.patch).toHaveBeenCalledExactlyOnceWith("/projects/p/pages/one?expectedWorkspaceId=w", {
    title,
    content,
    expectedRevision: 2,
  });
});

it("keeps the draft on dismissed cancellation and clears it on undo or explicit discard", async () => {
  await render(true);
  await click("Initial");
  await click("Cancel");
  await click("Dismiss");
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  state.editedSource = initial.content;
  await click("Draft");
  expect(hasDraft(scope.userId, host.id)).toBe(false);
  await changeTitle("Unsaved");
  await click("Cancel");
  await click("Confirm");
  expect(hasDraft(scope.userId, host.id)).toBe(false);
  expect(api.patch).not.toHaveBeenCalled();
});

async function selectTeam(edit: true | "live") {
  const first = { id: "first", name: "Team", color: "#123456" };
  let current = first;
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    if (path.includes("/tags/access?")) return { update: true };
    if (path.includes("/tags?")) return [{ ...current, count: 0, version: 1 }];
    return get?.(path);
  });
  const session = emptySession();
  const selections: unknown[] = [];
  const save = async (_path: string, input: { tagColors?: unknown[]; labels?: { colors: unknown[] } }) => {
    if (edit === "live" && !input.labels) return session;
    selections.push(input.labels?.colors ?? input.tagColors);
    if (selections.length === 1)
      throw Object.assign(new Error("wiki_label_selection_changed"), {
        status: 409,
      });
    return edit === "live" ? session : state.page;
  };
  api.post.mockResolvedValueOnce({ ...session, page: state.page }).mockImplementation(save);
  api.patch.mockImplementation(save);
  await render(edit);
  await until(() => !!host.querySelector(".wiki-label-trigger"));
  await click("Edit labels");
  await act(async () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Team"]')?.click());
  async function replaceTeam() {
    current = { ...first, id: "second" };
    const submit = edit === "live" ? "Done" : "Save";
    await click(submit);
    await until(() => host.textContent.includes("renamed or deleted"));
    await click("Edit labels");
    const option = () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Team"]');
    expect(option()).toBeTruthy();
    await act(async () => option()?.click());
    await act(async () => option()?.click());
    await click(submit);
    await until(() => selections.length === 2);
    return [first, current];
  }
  return { selections, replaceTeam };
}

it("keeps the live draft until a replacement is explicitly selected", async () => {
  const { selections, replaceTeam } = await selectTeam("live");
  const [first, current] = await replaceTeam();
  expect(selections).toEqual([[first], [current]]);
});
it("keeps the manual draft until a replacement is explicitly selected", async () => {
  const { selections, replaceTeam } = await selectTeam(true);
  const original = button("Initial")?.textContent ?? "";
  expect(original).toContain("Team");
  state.editedSource = original.replace('"Team"', '"eam","Other"');
  await click("Initial");
  await click("Edit labels");
  await act(async () => document.querySelector<HTMLButtonElement>('[role="option"][aria-label="Other"]')?.click());
  await act(async () =>
    document
      .querySelector<HTMLInputElement>(".wiki-label-picker input")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  state.editedSource = original;
  await click("Initial");
  const [first, current] = await replaceTeam();
  expect(selections).toEqual([[first], [current]]);
  state.editedSource = '---\ntags: ["New"]\n---\nEdited';
  await click("Initial");
  await click("Save");
  expect(selections[2]).toEqual([]);
});
it("waits for an upload and saves the draft with the refreshed page revision", async () => {
  state.files = [];
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  api.post.mockImplementationOnce(async () => {
    await pending;
    state.files = [file];
    state.page = { ...initial, revision: 3 };
    return file;
  });
  await render(true);
  await click("Initial");
  const input = host.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("Missing file field");
  const attachment = new File(["OK"], file.filename, { type: file.mimeType });
  Object.defineProperty(attachment, "arrayBuffer", {
    value: async () => new Uint8Array([79, 75]).buffer,
  });
  Object.defineProperty(input, "files", { value: [attachment] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(() => button("Save")?.disabled === true);
  expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/assets?expectedWorkspaceId=w", {
    filename: file.filename,
    mimeType: file.mimeType,
    base64: "T0s=",
  });
  await act(async () => resume());
  await until(() => !!button("Insert link") && !button("Save")?.disabled);
  await click("Insert link");
  await click("Save");
  expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
    title: "Title",
    content: "Draft\n\n[note.txt](/api/plugins/wiki/projects/p/pages/one/assets/f/download)",
    expectedRevision: 3,
  });
});

it("keeps local edits and advances the save revision after a confirmed unlink", async () => {
  await render(true);
  await click("Initial");
  await click("Unlink note.txt");
  expect(api.delete).not.toHaveBeenCalled();
  await click("Dismiss");
  expect(api.delete).not.toHaveBeenCalled();
  await click("Unlink note.txt");
  await click("Confirm");
  await until(() => !button("note.txt") && !button("Save")?.disabled);
  await click("Save");
  expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
    title: "Title",
    content: "Draft",
    expectedRevision: 3,
  });
});
it.each([{ title: "Other title" }, { content: "Concurrent text" }])(
  "keeps the original base when a concurrent edit arrives %j",
  async (change) => {
    await render(true);
    await click("Initial");
    state.page = { ...initial, revision: 3, ...change };
    await act(async () => {
      await client.invalidateQueries({ queryKey: key });
    });
    await until(() => client.getQueryData<WikiPage>(key)?.revision === 3);
    await click("Save");
    expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one?expectedWorkspaceId=w", {
      title: "Title",
      content: "Draft",
      expectedRevision: 2,
    });
  },
);
it("refreshes live uploads after sync and coalesces rapid confirmed revisions", async () => {
  const session = emptySession();
  let complete!: (result: unknown) => void;
  const firstSync = new Promise((resolve) => {
    complete = resolve;
  });
  api.post
    .mockResolvedValueOnce({ ...session, page: state.page })
    .mockReturnValueOnce(firstSync)
    .mockResolvedValue(session);
  await render("live");
  await until(() => host.textContent.includes(file.filename) && api.post.mock.calls.length >= 2);
  expect(api.post.mock.calls.slice(0, 2).map(([path]) => path)).toEqual([
    "/projects/p/pages/one/sync/open?expectedWorkspaceId=w",
    "/projects/p/pages/one/sync?expectedWorkspaceId=w",
  ]);
  const fileReads = () => api.get.mock.calls.filter(([url]) => url.includes("/assets?")).length;
  expect(fileReads()).toBe(1);
  state.files = [{ ...file, filename: "shared.txt" }];
  state.page = { ...state.page, revision: 3 };
  await act(async () => complete({ ...session, page: state.page }));
  await until(() => host.textContent.includes("shared.txt"));
  expect(fileReads()).toBe(2);
  vi.useFakeTimers();
  try {
    for (const revision of [3, 4, 5]) {
      await act(async () => {
        client.setQueryData(key, { ...state.page, revision, content: "Editing" });
        await vi.advanceTimersByTimeAsync(25);
      });
    }
    expect(fileReads()).toBe(2);
    await act(async () => vi.advanceTimersByTimeAsync(1600));
    expect(fileReads()).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it("compares both complete headers and submits the reviewed label's chosen color", async () => {
  // jsdom has no native modal dialog implementation.
  stubDomMethods(HTMLDialogElement.prototype, { showModal() {}, close() {} });
  const prefix = "\ufeff---\r\n# retain comment\r\ncustom: original\r\n---\r\n";
  const latest = {
    ...initial,
    title: "Remote title",
    content: prefix.replace("original", 'remote\r\ntags: ["Remote"]') + "Remote body\r\n",
    revision: 3,
  };
  client.setQueryData(key, { ...initial, content: prefix + "Body" });
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    const url = new URL(path, "https://example.test");
    if (url.pathname === "/projects/p/tags/access") {
      return { update: true, create: true, remove: false };
    }
    if (url.pathname === "/projects/p/pages/one") {
      return latest;
    }
    return get?.(path);
  });
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await until(() => !!host.querySelector(".wiki-label-trigger"));
  await click("Edit labels");
  const field = document.querySelector<HTMLInputElement>(".wiki-label-picker input");
  if (!field) throw new Error("Missing labels field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "Colour");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const dialog = host.querySelector("dialog");
  const tint = dialog?.querySelector<HTMLInputElement>("input[type=color]");
  if (!dialog || !tint) throw new Error("Missing label color picker");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(tint, "#345678");
    tint.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saveLabel = Array.from(dialog.querySelectorAll("button")).find((el) => el.textContent === "Save");
  await act(async () => saveLabel?.click());
  await click("Save");
  await until(() => !!button("Review draft against revision"));
  const draftPrefix = prefix.replace("original\r\n", 'original\r\ntags: ["Colour"]\r\n');
  expect([...host.querySelectorAll("pre")].map((el) => el.textContent)).toEqual([
    prefix.replace("original", 'remote\r\ntags: ["Remote"]'),
    draftPrefix,
  ]);
  await click("Review draft against revision");
  expect(host.querySelector<HTMLElement>(".wiki-label-chip i")?.style.backgroundColor).toBe("rgb(52, 86, 120)");
  await click("Save");

  const requests = api.get.mock.calls.map(([path]) => new URL(path, "https://example.test"));
  for (const endpoint of ["/projects/p/tags/access", "/projects/p/pages/one"]) {
    const reads = requests.filter((url) => url.pathname === endpoint);
    expect(reads.length).toBeGreaterThan(0);
    for (const url of reads) expect(url.searchParams.getAll("expectedWorkspaceId")).toEqual(["w"]);
  }
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    title: latest.title,
    content: draftPrefix.replace("original", "remote") + "Remote body\r\n",
    tagColors: [{ name: "Colour", color: "#345678" }],
  });
});

async function reviewDisputedLabels(baseFields: string, draftFields: string, comment = "shared") {
  const body = "Body\r\n";
  const open = "\ufeff---\r\n# shared\r\n",
    close = "---\r\n" + body;
  const base = baseFields ? open + baseFields + close : "\ufeff" + body;
  const mine = "tags: ['Local']\r\n",
    remote = "tags: [Remote]\r\n";
  const latest = {
    ...initial,
    revision: 3,
    content: open + remote + "version: 2\r\n" + close,
  };
  state.page = { ...initial, content: base };
  client.setQueryData(key, state.page);
  state.editedSource = open.replace("# shared", "# " + comment) + draftFields + close;
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
  );
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await click(baseFields ? "version:" : "Body");
  await click("Save");
  await click("Review draft against revision");
  return latest.content.replace(remote, mine);
}
it.each([
  ["before", "version: 1\r\n", "tags: ['Local']\r\nversion: 1\r\n"],
  ["after", "version: 1\r\n", "version: 1\r\ntags: ['Local']\r\n"],
  ["first", "", "tags: ['Local']\r\n"],
])(
  "reviews disputed labels while keeping the independent version or the draft (%s)",
  async (_scenario, baseFields, draftFields) => {
    const content = await reviewDisputedLabels(baseFields, draftFields);
    await click("Save");
    expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
      expectedRevision: 3,
      content,
    });
  },
);
it("keeps a disputed label draft open for competing comments", async () => {
  const content = await reviewDisputedLabels("", "tags: ['Local']\r\n", "local");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(translations["en-US"].draftBoundaryConflict);
  expect(button("Save")?.disabled).toBe(true);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(api.patch).toHaveBeenCalledTimes(1);
  state.editedSource = content;
  await click("# local");
  await click("Review draft against revision");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    content,
  });
});
it("keeps the saved label spelling and body when explicitly reapplying a disputed version", async () => {
  const base = "\ufeff---\r\nversion: '1'\r\ntags: [Initial]\r\n---\r\nBefore\r\n";
  state.page = { ...initial, content: base };
  client.setQueryData(key, state.page);
  state.editedSource = base.replace("'1'", "'mine'");
  const latest = {
    ...state.page,
    revision: 3,
    content: base.replace("'1'", "'theirs'").replace("[Initial]", "['Remote']").replace("Before", "After"),
  };
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
  );
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await click("version:");
  await click("Save");
  await click("Review draft against revision");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    content: latest.content.replace("'theirs'", "'mine'"),
  });
});

it("keeps the draft open when applying it would reclassify the other author's body as YAML", async () => {
  const base = "---\nversion: 1\n---\nBody";
  state.page = { ...initial, content: base };
  client.setQueryData(key, state.page);
  state.editedSource = "Body";
  const latest = {
    ...state.page,
    revision: 3,
    content: base.replace("Body", "---\ntags: [Example]\n---\nBody"),
  };
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) =>
    new URL(path, "https://example.test").pathname === "/projects/p/pages/one" ? latest : get?.(path),
  );
  api.patch.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
  await render(true);
  await click("version:");
  await click("Save");
  await click("Review draft against revision");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Markdown");
  expect(button("Save")?.disabled).toBe(true);
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(api.patch).toHaveBeenCalledTimes(1);
  const draftEditor = Array.from(host.querySelectorAll<HTMLButtonElement>(".wiki-panel-editor-field button")).find(
    (button) => button.textContent === "Body",
  );
  if (!draftEditor) throw new Error("Missing retained draft");
  state.editedSource = "```yaml\n---\ntags: [Example]\n---\n```\n\nBody";
  await act(async () => draftEditor.click());
  await click("Review draft against revision");
  await click("Save");
  expect(api.patch.mock.calls.at(-1)?.[1]).toMatchObject({
    expectedRevision: 3,
    content: state.editedSource,
  });
});

it("refreshes label access after a refused manual save and keeps the draft", async () => {
  let allowed = true;
  const get = api.get.getMockImplementation();
  api.get.mockImplementation(async (path: string) => {
    if (new URL(path, "https://example.test").pathname.endsWith("/tags/access"))
      return { update: allowed, create: allowed, remove: false };
    return get?.(path);
  });
  await render(true);
  await until(() => !!host.querySelector(".wiki-label-trigger"));
  await click("Initial");
  allowed = false;
  api.patch.mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));
  await click("Save");
  await until(() => !!host.querySelector('[role="alert"]'));
  await until(() => !host.querySelector(".wiki-label-trigger"));
  expect(hasDraft(scope.userId, host.id)).toBe(true);
  expect(button("Draft")).toBeTruthy();
  expect(api.patch).toHaveBeenCalledTimes(1);
});
