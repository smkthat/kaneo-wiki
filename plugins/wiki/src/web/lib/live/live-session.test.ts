/** Exercise live-session synchronization and label-conflict recovery. */
import { assert, expect, it, vi } from "vitest";
import { patchTags } from "../../../domain/tags.js";
import * as Y from "yjs";
import type { SyncInput, SyncResult } from "../../../sync.js";
import { decode, encode, LiveSession } from "./session.js";

function fixture() {
  const remote = new Y.Doc();
  const initial = {
    revision: 1,
    content: "",
    authorId: null,
    id: "p",
    parentId: null,
    position: 0,
    title: "Start",
    updatedAt: "",
    deletedAt: null,
  };
  const open = {
    page: initial,
    vector: encode(Y.encodeStateVector(remote)),
    update: encode(Y.encodeStateAsUpdate(remote)),
    generation: "room",
  };
  let prefix = "";
  const post = vi.fn(async (input: SyncInput): Promise<SyncResult> => {
    if (input.labels) {
      if (input.labels.base !== prefix) throw Object.assign(new Error("wiki_label_conflict"), { status: 409 });
      prefix = patchTags(prefix, input.labels.names);
    }
    if (input.update) Y.applyUpdate(remote, decode(input.update));
    return {
      generation: "room",
      vector: encode(Y.encodeStateVector(remote)),
      update: encode(Y.encodeStateAsUpdate(remote, decode(input.vector))),
      peers: [],
      page: {
        ...initial,
        revision: 2,
        content: prefix + remote.getText().toString(),
        title: input.title?.value ?? initial.title,
      },
    };
  });
  const client = new LiveSession(open, post, () => {});
  return { client, remote, post, open };
}

it("keeps changes made during a request and merges a simultaneous remote edit", async () => {
  const { client, remote } = fixture();
  try {
    const text = client.doc.getText();
    text.insert(0, "A");
    remote.getText().insert(0, "B");
    const send = client.sync();
    text.insert(text.length, "C");
    await send;
    expect(client.getSnapshot().dirty).toBe(true);
    await client.sync();
    expect(remote.getText().toString()).toBe(text.toString());
    expect([...text.toString()].sort()).toEqual(["A", "B", "C"]);
    expect(client.getSnapshot().dirty).toBe(false);
    text.delete(0, text.length);
    await client.sync();
    expect(remote.getText().length).toBe(0);
  } finally {
    client.destroy();
    remote.destroy();
  }
});
it("retries a disconnected writer and never acknowledges an invalidated draft", async () => {
  const { client, remote, post } = fixture();
  try {
    client.doc.getText().insert(0, "Offline");
    post.mockRejectedValueOnce(new Error("network"));
    await client.sync();
    expect(client.getSnapshot()).toMatchObject({
      dirty: true,
      status: "offline",
    });
    await client.sync();
    expect(remote.getText().toString()).toBe("Offline");
    client.setTitle("Edited");
    post.mockRejectedValueOnce(Object.assign(new Error("wiki_generation_conflict"), { status: 409 }));
    await client.sync();
    expect(client.getSnapshot()).toMatchObject({
      dirty: true,
      status: "stale",
      title: "Edited",
    });
  } finally {
    client.destroy();
    remote.destroy();
  }
});
it("preserves a conflicting title and submits only an explicit resolution", async () => {
  const { client, remote, post } = fixture();
  try {
    client.setTitle("Private draft");
    post.mockRejectedValueOnce(Object.assign(new Error("wiki_title_conflict"), { status: 409 }));
    await client.sync();
    await client.sync();
    expect(post.mock.calls.at(-1)?.[0].title).toBeUndefined();
    expect(client.getSnapshot()).toMatchObject({
      titleConflict: true,
      title: "Private draft",
    });
    client.resolveTitle(true);
    await client.sync();
    expect(post.mock.calls.at(-1)?.[0].title?.value).toBe("Private draft");
  } finally {
    client.destroy();
    remote.destroy();
  }
});

it("keeps a title revert protected while the original write is in flight", async () => {
  const { client, remote, post } = fixture();
  try {
    client.setTitle("New ");
    const save = client.sync();
    client.setTitle("Start");
    expect(client.getSnapshot().dirty).toBe(true);
    await save;
    expect(client.getSnapshot().dirty).toBe(true);
    await client.sync();
    expect(post.mock.calls.at(-1)?.[0].title).toEqual({
      expected: "New",
      value: "Start",
    });
    expect(client.getSnapshot().dirty).toBe(false);
    client.setTitle("Another ");
    await client.sync();
    expect(client.getSnapshot().title).toBe("Another ");
  } finally {
    client.destroy();
    remote.destroy();
  }
});
it("never resubmits a revoked session and isolates pending recovery by user and page", async () => {
  const { client, remote, post, open } = fixture();
  post.mockRejectedValueOnce(Object.assign(new Error("revoked"), { status: 403 }));
  await client.sync();
  client.doc.getText().insert(0, "Pending");
  expect(client.getSnapshot()).toMatchObject({ status: "denied", dirty: true });
  client.retain("alice/page");
  client.leave();
  expect(post).toHaveBeenCalledTimes(1);
  const other = LiveSession.resume("bob/page", open, post, () => {});
  const restored = LiveSession.resume("alice/page", { ...open, generation: "new" }, post, () => {});
  try {
    expect(other.doc.getText().length).toBe(0);
    expect(restored.doc.getText().toString()).toBe("Pending");
    expect(restored.getSnapshot()).toMatchObject({
      status: "stale",
      dirty: true,
    });
    await restored.sync();
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    restored.destroy();
    other.destroy();
    remote.destroy();
  }
});

it("keeps a local title revert across a remount after the server accepted a previous title", async () => {
  const { client, remote, post, open } = fixture();
  client.setTitle("Temporary");
  const write = client.sync();
  client.setTitle("Start");
  client.retain("alice/rename");
  client.leave();
  await write;
  const session = LiveSession.resume(
    "alice/rename",
    { ...open, page: { ...open.page, title: "Temporary", revision: 2 } },
    post,
    () => {},
  );
  try {
    expect(session.getSnapshot()).toMatchObject({
      title: "Start",
      titleConflict: true,
      dirty: true,
    });
  } finally {
    session.destroy();
    remote.destroy();
  }
});

it("retains the exact label draft on denial and when a stale generation reopens", async () => {
  const { client, remote, post, open } = fixture();
  const draft = {
    base: "\uFEFF---\r\ntags: []\r\n---\r\n",
    source: "\uFEFF---\r\ntags: [QA]\r\n---\r\nHandwritten  🧭\r\n",
    colors: [{ name: "QA", color: "#345678" }],
  };
  client.setLabels(draft);
  const denial = Object.assign(new Error("denied"), { status: 403 });
  post.mockRejectedValueOnce(denial).mockRejectedValueOnce(denial);
  await expect(client.flush()).rejects.toThrow();
  expect(client.getSnapshot()).toMatchObject({
    status: "denied",
    labels: draft,
  });
  client.retain("label-recovery");
  client.leave();
  const restored = LiveSession.resume("label-recovery", { ...open, generation: "replaced" }, post, () => {});
  try {
    expect(restored.getSnapshot()).toMatchObject({
      status: "stale",
      labels: draft,
    });
    await expect(restored.flush()).rejects.toThrow();
    expect(post).toHaveBeenCalledTimes(2);
    const retry = post.mock.calls[1];
    assert.isDefined(retry);
    expect(retry[0].labels).toBeUndefined();
  } finally {
    restored.destroy();
    remote.destroy();
  }
});

it("keeps a second label edit made before the first save returns", async () => {
  const { client, remote, post } = fixture();
  try {
    const first = { base: "", source: "---\ntags: [First]\n---\n", colors: [] };
    client.setLabels(first);
    const save = client.flush();
    const second = {
      ...first,
      source: first.source.replace("First", "Second"),
    };
    client.setLabels(second);
    await expect(save).rejects.toThrow();
    expect(client.getSnapshot().labels).toEqual({
      ...second,
      base: patchTags("", ["First"]),
    });
    await client.flush();
    expect(post.mock.calls.map(([input]) => input.labels?.names)).toEqual([["First"], ["Second"]]);
  } finally {
    client.destroy();
    remote.destroy();
  }
});

it.each([true, false])("continues syncing the body while comparing conflicting labels (keep %s)", async (keep) => {
  const { client, remote, post, open } = fixture();
  const peer = new LiveSession(open, post, () => {});
  const draft = {
    base: "",
    source: patchTags("", ["Mine"]),
    colors: [{ name: "Mine", color: "#345678" }],
  };
  try {
    client.setLabels(draft);
    expect(client.getSnapshot().status).toBe("pending");
    client.doc.getText().insert(0, "body");
    await client.sync();
    expect(post.mock.calls.at(-1)?.[0].labels).toBeUndefined();
    expect(client.getSnapshot().status).toBe("pending");
    peer.setLabels({ ...draft, source: patchTags("", ["Other"]) });
    await peer.flush();
    await expect(client.flush()).rejects.toThrow();
    client.doc.getText().insert(4, "!");
    await client.sync();
    expect(remote.getText().toString()).toBe("body!");
    expect(client.getSnapshot()).toMatchObject({
      labelConflict: "ready",
      labels: draft,
      status: "pending",
      page: { content: patchTags("body!", ["Other"]) },
    });
    client.resolveLabels(keep);
    await client.flush();
    expect(client.getSnapshot().page.content).toBe(patchTags("body!", [keep ? "Mine" : "Other"]));
  } finally {
    client.destroy();
    peer.destroy();
    remote.destroy();
  }
});
it("keeps syncing edits while the author replaces a stale directory selection", async () => {
  const { client, remote, post } = fixture();
  const draft = {
    base: "",
    source: patchTags("", ["Pick"]),
    colors: [{ id: "old", name: "Pick", color: "#345678" }],
  };
  try {
    client.setLabels(draft);
    client.doc.getText().insert(0, "body");
    post.mockRejectedValueOnce(Object.assign(new Error("wiki_label_selection_changed"), { status: 409 }));
    await expect(client.flush()).rejects.toThrow();
    await client.sync();
    expect(remote.getText().toString()).toBe("body");
    expect(client.getSnapshot()).toMatchObject({
      labels: draft,
      status: "pending",
      labelConflict: "selection",
    });
    client.setLabels({ ...draft, source: "", colors: [] });
    await client.flush();
    expect(client.getSnapshot().page.content).toBe("body");
  } finally {
    client.destroy();
    remote.destroy();
  }
});
it("keeps the downloadable label draft when the conflict refresh goes offline", async () => {
  const { client, remote, post } = fixture();
  const draft = {
    base: "",
    source: patchTags("🧭 body", ["Local"]),
    colors: [],
  };
  try {
    client.setLabels(draft);
    post.mockRejectedValueOnce(Object.assign(new Error("wiki_label_conflict"), { status: 409 }));
    post.mockRejectedValueOnce(new Error("offline"));
    await expect(client.flush()).rejects.toThrow();
    expect(client.getSnapshot()).toMatchObject({
      labels: draft,
      status: "offline",
      labelConflict: "refreshing",
    });
    await client.sync();
    expect(client.getSnapshot()).toMatchObject({
      labels: draft,
      status: "pending",
      labelConflict: "ready",
    });
    expect(post.mock.calls.slice(1).every(([input]) => !input.labels)).toBe(true);
  } finally {
    client.destroy();
    remote.destroy();
  }
});

it("preserves offline feedback while staging labels", async () => {
  const { client, remote, post } = fixture();
  try {
    post.mockRejectedValueOnce(new Error("offline"));
    await client.sync();
    client.setLabels({
      base: "",
      source: patchTags("", ["Local"]),
      colors: [],
    });
    expect(client.getSnapshot().status).toBe("offline");
    await client.sync();
    expect(client.getSnapshot().status).toBe("pending");
  } finally {
    client.destroy();
    remote.destroy();
  }
});

it.each([true, false])("keeps body sync and the latest draft after labels are denied (retry %s)", async (retry) => {
  vi.useFakeTimers();
  const { client, remote, post, open } = fixture();
  const peer = new LiveSession(open, post, () => {});
  const draft = { base: "", source: patchTags("", ["First"]), colors: [] };
  const edited = { ...draft, source: patchTags("", ["Second"]) };
  try {
    client.start();
    client.doc.getText().insert(0, "A");
    client.setLabels(draft);
    post.mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }));
    const finish = client.flush();
    client.setLabels(edited);
    client.doc.getText().insert(1, "B");
    await expect(finish).rejects.toThrow();
    expect(remote.getText().toString()).toBe("AB");
    expect(client.getSnapshot()).toMatchObject({
      status: "pending",
      dirty: false,
      labelConflict: "denied",
      labels: edited,
    });
    await peer.sync();
    peer.doc.getText().insert(2, "C");
    await peer.sync();
    await vi.advanceTimersByTimeAsync(1200);
    expect(client.doc.getText().toString()).toBe("ABC");
    await expect(client.flush()).rejects.toThrow();
    expect(post.mock.calls.slice(1).every(([input]) => !input.labels)).toBe(true);
    client.resolveLabels(retry);
    await client.flush();
    expect(post.mock.calls.at(-1)?.[0].labels?.names).toEqual(retry ? ["Second"] : undefined);
  } finally {
    client.destroy();
    peer.destroy();
    remote.destroy();
    vi.useRealTimers();
  }
});
