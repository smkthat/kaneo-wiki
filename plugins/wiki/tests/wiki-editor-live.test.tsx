// @vitest-environment jsdom
/** Verify synchronized edits, presence and independent undo histories in two editor views. */
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { mergeDocument, seedDocument } from "../src/server/collaboration/document.js";
import type { SyncPeer } from "../src/sync.js";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { setCollaboratorNames } from "../src/web/lib/live/extensions.js";
import { decode, encode, LiveSession } from "../src/web/lib/live/session.js";
import { translate } from "./translate.js";
import { setupEditorView } from "./wiki-editor-fixture.js";
import * as Y from "yjs";

const fixture = setupEditorView();

it("binds two visual editors to the HTTP projection and isolates their undo histories", async () => {
  const initial = "## Shared\r\n\r\n🧭 Start";
  let page = {
    id: "p",
    revision: 1,
    content: initial,
    title: "Page",
    parentId: null,
    authorId: null,
    position: 0,
    deletedAt: null,
    updatedAt: "",
  };
  let stored = seedDocument(initial);
  const peers: SyncPeer[] = [];
  function connect() {
    const open = {
      generation: "room",
      page,
      update: encode(stored.state),
      vector: encode(stored.vector),
    };
    return new LiveSession(
      open,
      async (input) => {
        if (input.update) {
          const merged = mergeDocument(page.content, stored.state, input.update);
          stored = merged;
          page = {
            ...page,
            revision: page.revision + 1,
            content: merged.content,
          };
        }
        return {
          generation: "room",
          page,
          peers: [...peers],
          vector: encode(stored.vector),
          update: encode(Y.diffUpdate(stored.state, decode(input.vector))),
        };
      },
      () => {},
    );
  }
  const a = connect(),
    b = connect();
  try {
    await act(async () =>
      fixture.root.render(
        <>
          <WikiEditor editable value={initial} session={a} />
          <WikiEditor editable value={initial} session={b} />
        </>,
      ),
    );
    const [one, two] = Array.from(
      fixture.host.querySelectorAll<HTMLElement & { editor: Editor }>(".wiki-editor-content"),
    );
    if (!one || !two) throw new Error("Expected both collaborative editors to mount");
    expect(one.textContent).toBe("Shared🧭 Start");
    await act(async () => {
      await a.sync();
      await b.sync();
    });
    expect(page).toMatchObject({ revision: 1, content: initial });
    expect(a.getSnapshot().dirty).toBe(false);
    await act(async () => {
      one.editor.commands.insertContentAt(1, "Left ");
      two.editor.commands.insertContentAt(two.editor.state.doc.content.size - 1, " Right");
      await a.sync();
      await b.sync();
      await a.sync();
    });
    expect(page.content).toContain("## Left Shared");
    expect(one.textContent).toBe("Left Shared🧭 Start Right");
    expect(two.textContent).toBe(one.textContent);
    await act(async () => {
      one.editor.commands.undo();
      await a.sync();
      await b.sync();
    });
    expect(two.textContent).toBe("Shared🧭 Start Right");
    expect(page.content).toContain("Start Right");

    const anchor = Y.createRelativePositionFromTypeIndex(b.doc.getXmlFragment("default"), 0);
    peers.push({
      clientId: b.doc.clientID,
      userId: "b",
      color: "#2563eb",
      cursor: { anchor, head: anchor },
    });
    const names = new Map<string, string>();
    await act(async () => {
      setCollaboratorNames(one.editor, a, names, "Member");
      await a.sync();
    });
    await vi.waitFor(() => {
      expect(one.querySelector(".collaboration-carets__label")?.textContent).toBe("Member");
    });
    const label = one.querySelector(".collaboration-carets__label");
    const fallback = translate("ru-RU")("liveMember");
    await act(async () => setCollaboratorNames(one.editor, a, names, fallback));
    expect(label?.textContent).toBe(fallback);
    await act(async () => setCollaboratorNames(one.editor, a, new Map([["b", "Taylor"]]), fallback));
    expect(label?.textContent).toBe("Taylor");
    expect(a.getSnapshot().dirty).toBe(false);
    const remote = new Y.Doc();
    try {
      Y.applyUpdate(remote, stored.state);
      const heading = remote.getXmlFragment("default").get(0) as Y.XmlElement;
      (heading.get(0) as Y.XmlText).insert(0, "🧭");
      const change = encode(Y.encodeStateAsUpdate(remote, stored.vector));
      const merged = mergeDocument(page.content, stored.state, change);
      stored = merged;
      page = { ...page, revision: page.revision + 1, content: merged.content };
      const revision = page.revision;
      await act(async () => {
        await a.sync();
        await b.sync();
        await a.sync();
      });
      expect(page.revision).toBe(revision);
      expect(one.editor.state.doc.firstChild?.textContent).toBe("🧭Shared");
      await act(async () => {
        one.editor.view.dispatch(one.editor.state.tr.insertText("😀", 1));
        one.editor.commands.setEmoji("smile");
        await a.sync();
        await b.sync();
      });
      const headingContent = two.editor.state.doc.firstChild?.content.content ?? [];
      expect(headingContent.filter((node) => node.type.name === "emoji").map((node) => node.attrs?.name)).toEqual(
        expect.arrayContaining(["grinning", "smile"]),
      );
    } finally {
      remote.destroy();
    }
  } finally {
    await act(async () => fixture.root.render(null));
    a.destroy();
    b.destroy();
  }
});
