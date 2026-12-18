// @vitest-environment jsdom

import { scope, page, api, thread, root, client, settle, button, click, refresh, enter } from "./review-fixture.js";
import { it, expect, vi } from "vitest";
import { act } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReviewTools } from "./review-tools.js";

async function anchoredComment() {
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
      content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }],
    },
  });
  const flush = vi.fn(async () => ({ ...page, revision: 7 }));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ReviewTools scope={scope} page={page} editor={editor} flush={flush} />
      </QueryClientProvider>,
    ),
  );
  editor.commands.setTextSelection({ from: 1, to: 6 });
  await act(async () => openComment(editor));
  await settle();
  await enter("Add comment", "Check this");
  return {
    flush,
    close: async () => {
      await act(async () => root.render(null));
      editor.destroy();
      element.remove();
    },
  };
}
it("waits for autosave and sends the selected text and revision", async () => {
  const { flush, close } = await anchoredComment();
  await click("Post comment");
  expect(flush).toHaveBeenCalledOnce();
  expect(api.post).toHaveBeenCalledWith(
    expect.stringMatching(/review\/threads\?expectedWorkspaceId=workspace$/),
    expect.objectContaining({
      body: "Check this",
      anchor: {
        format: "body-v1",
        revision: 7,
        from: 1,
        to: 6,
        quote: "First",
      },
    }),
  );
  await close();
});
it("offers an explicit page comment after an anchor conflict without dropping the draft", async () => {
  const { close } = await anchoredComment();
  try {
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
