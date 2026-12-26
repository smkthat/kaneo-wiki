// @vitest-environment jsdom

import {
  scope,
  page,
  api,
  thread,
  root,
  client,
  settle,
  button,
  click,
  refresh,
  enter,
  deferred,
  renderReview,
} from "./review-fixture.js";
import { it, expect, vi } from "vitest";
import { act } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReviewTools } from "./review-tools.js";
import type { WikiPage } from "../../../contracts.js";

/** Mount a real editor with selected text and expose the review shortcut. */
async function selectedEditor(flush: () => Promise<WikiPage>, text = "First") {
  const { Editor } = await import("@tiptap/core");
  const { createWikiExtensions } = await import("../../../shared/document/markdown.js");
  const { openComment } = await import("./highlights.js");
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createWikiExtensions(),
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  });
  await renderReview(page, { editor, flush });
  editor.commands.setTextSelection({ from: 1, to: text.length + 1 });
  return {
    open: async () => {
      await act(async () => openComment(editor));
      await settle();
    },
    close: async () => {
      await act(async () => root.render(null));
      editor.destroy();
      element.remove();
    },
  };
}
it("waits for autosave and sends the selected text and revision", async () => {
  const saved = deferred<WikiPage>();
  const flush = vi.fn(() => saved.promise);
  const { open, close } = await selectedEditor(flush);
  try {
    await open();
    expect(flush).toHaveBeenCalledOnce();
    expect(button("Comment")?.disabled).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await open();
    expect(flush).toHaveBeenCalledOnce();

    await act(async () => saved.resolve({ ...page, revision: 7 }));
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("First");
    await enter("Add comment", "Check this");
    await click("Post comment");
    expect(flush).toHaveBeenCalledOnce();
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/review\/threads\?expectedWorkspaceId=workspace$/),
      {
        body: "Check this",
        anchor: { format: "body-v1", revision: 7, from: 1, to: 6, quote: "First" },
        suggestionId: undefined,
      },
    );
  } finally {
    await close();
  }
});
it("clips a long quote without splitting a surrogate pair or shortening the selected range", async () => {
  const prefix = "A".repeat(511);
  const text = prefix + "🌿";
  const { open, close } = await selectedEditor(async () => ({ ...page, content: text, revision: 8 }), text);
  try {
    await open();
    await enter("Add comment", "Long quote");
    await click("Post comment");
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/review\/threads\?/),
      expect.objectContaining({ anchor: { format: "body-v1", revision: 8, from: 1, to: 514, quote: prefix } }),
    );
  } finally {
    await close();
  }
});

it("filters suggestions by the current selection without saving a draft", async () => {
  const flush = vi.fn(async () => page);
  const { close } = await selectedEditor(flush);
  try {
    await click("Review");
    expect(document.querySelector('input[aria-label="Select suggestion 2"]')).not.toBeNull();
    await click("In selection");
    expect(document.querySelector('input[aria-label="Select suggestion 1"]')).not.toBeNull();
    expect(document.querySelector('input[aria-label="Select suggestion 2"]')).toBeNull();
    expect(flush).not.toHaveBeenCalled();
  } finally {
    await close();
  }
});

it("offers an explicit page comment after an anchor conflict without dropping the draft", async () => {
  const { open, close } = await selectedEditor(async () => ({ ...page, revision: 7 }));
  try {
    await open();
    await enter("Add comment", "Check this");
    api.post.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
    await click("Post comment");
    expect(button("Post comment")?.disabled).toBe(true);
    await click("Comment on entire page");
    await click("Post comment");
    expect(api.post).toHaveBeenLastCalledWith(expect.stringMatching(/threads\?expectedWorkspaceId=workspace$/), {
      body: "Check this",
      anchor: undefined,
      suggestionId: undefined,
    });
  } finally {
    await close();
  }
});

it("retains mapped highlights during autosave and ignores stale coordinates", async () => {
  const { Editor } = await import("@tiptap/core");
  const { createWikiExtensions } = await import("../../../shared/document/markdown.js");
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createWikiExtensions(),
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }],
    },
  });
  async function render(revision: number, unsaved = false) {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <ReviewTools scope={scope} page={{ ...page, revision }} editor={editor} unsaved={unsaved} />
        </QueryClientProvider>,
      ),
    );
  }
  await render(4);
  const old = {
    ...thread,
    mappedAnchor: { from: 1, to: 6, revision: 4, quote: "First" },
  };
  await refresh([], [old]);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await act(async () => {
    editor.commands.insertContentAt(1, "New ");
  });
  await render(4, true);
  await refresh([], [old]);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await render(5);
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("First");
  await refresh(
    [],
    [
      {
        ...old,
        mappedAnchor: {
          ...old.mappedAnchor,
          from: 1,
          to: 4,
          revision: 5,
          quote: "New",
        },
      },
    ],
  );
  expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("New");
  await act(async () => root.render(null));
  editor.destroy();
  element.remove();
});
