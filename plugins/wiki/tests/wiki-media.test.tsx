// @vitest-environment jsdom
import { EmbedBlock, KaneoImage } from "@local/kaneo-editor";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Editor, type JSONContent } from "@tiptap/core";
import { EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { act, type ButtonHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, assert, beforeEach, expect, it, vi } from "vitest";
import { MediaProvider, MediaTools, mediaViews, openMediaPicker } from "../src/web/components/editor/media/index.js";
import { createMediaExtensions } from "../src/shared/document/media/schema.js";
import { wikiKey } from "../src/web/lib/wiki-data.js";
import { translate } from "./translate.js";

const scope = {
  workspaceId: "workspace",
  projectId: "project",
  userId: "author",
};
const path = "/projects/project/pages/page/assets";
const local = `/api/plugins/wiki${path}/file/download`;
const api = { get: vi.fn(), post: vi.fn() };
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
let editor: Editor;
let locale: Parameters<typeof translate>[0];

vi.mock("@kaneo/plugin-sdk/ui", () => ({
  Button: ({
    size: _size,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    size?: string;
    variant?: string;
  }) => <button {...props} />,
  Input: "input",
  Label: "label",
  Spinner: () => null,
}));
vi.mock("@kaneo/plugin-sdk/web", () => ({
  useT: () => translate(locale),
  usePluginApi: () => api,
  isPluginApiError: () => false,
}));

beforeEach(() => {
  locale = "en-US";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ClipboardEvent", Event);
  vi.stubGlobal("scrollBy", vi.fn());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.get.mockReset().mockResolvedValue({ url: "https://signed.example/private" });
  api.post.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  editor?.destroy();
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
});

async function render(content: JSONContent[], revision?: number, editable = false) {
  editor = new Editor({
    extensions: mediaViews([StarterKit, KaneoImage, EmbedBlock, ...createMediaExtensions()]),
    editable,
    content: { type: "doc", content },
    editorProps: { transformPastedHTML: () => "" },
  });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MediaProvider scope={scope} pageId="page" revision={revision}>
          <EditorContent editor={editor} />
          {editable && <MediaTools editor={editor} />}
        </MediaProvider>
      </QueryClientProvider>,
    ),
  );
}

it("keeps all third-party content inert until the user consents to the shown domain", async () => {
  await render([
    {
      type: "image",
      attrs: { src: "https://images.example/file.png", alt: "Illustration" },
    },
    { type: "audio", attrs: { src: "https://files.example/sample.ogg" } },
    { type: "video", attrs: { src: "https://files.example/demo.mp4" } },
    { type: "youtube", attrs: { src: "https://youtu.be/0123456789a" } },
    { type: "twitch", attrs: { src: "https://www.twitch.tv/videos/123" } },
    {
      type: "embedBlock",
      attrs: { url: "https://slides.example/embed", mode: "embed" },
    },
  ]);
  expect(api.get).not.toHaveBeenCalled();
  expect(host.querySelector("iframe,img,audio,video")).toBeNull();
  const buttons = [...host.querySelectorAll("button")];
  const t = translate(locale);
  const consentButton = (label: string) => {
    const button = buttons.find((item) => item.textContent === label);
    assert.isDefined(button, label);
    return button;
  };
  await act(async () => consentButton(t("mediaLoadImage", { host: "images.example" })).click());
  expect(host.querySelector("img")?.src).toBe("https://images.example/file.png");
  expect(host.querySelector("iframe,audio,video")).toBeNull();
  await act(async () => consentButton(t("mediaLoadYouTube", { host: "www.youtube-nocookie.com" })).click());
  expect(host.querySelector("iframe")?.src).toBe("https://www.youtube-nocookie.com/embed/0123456789a");
  await act(async () => {
    editor.commands.setContent(
      {
        type: "doc",
        content: [{ type: "image", attrs: { src: "https://other.example/file.png" } }],
      },
      { emitUpdate: false },
    );
  });
  expect(host.querySelector("img,iframe")).toBeNull();
});

it("requests only current-page signed URLs and includes the revision for history previews", async () => {
  await render(
    [
      { type: "image", attrs: { src: local } },
      { type: "image", attrs: { src: local.replace("/page/", "/other/") } },
      { type: "video", attrs: { src: "javascript:alert(0)" } },
      { type: "audio", attrs: { src: "https://name:password@bad.example" } },
    ],
    7,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(api.get).toHaveBeenCalledExactlyOnceWith(`${path}/file/download?revision=7`);
  expect(host.querySelector("img")?.src).toBe("https://signed.example/private");
  expect(host.querySelector("button,audio,video")).toBeNull();
});

it("localizes consent, captions and the picker without changing hosts, labels or document data", async () => {
  locale = "ru-RU";
  const ru = translate(locale);
  const domain = "example.org";
  await render(
    [
      {
        type: "video",
        attrs: {
          src: `https://${domain}/sample.mp4`,
          title: "Author video title",
          captions: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello",
        },
      },
    ],
    undefined,
    true,
  );
  const initial = editor.getJSON();
  const consent = host.querySelector("button");
  expect(consent?.textContent).toBe(ru("mediaLoadVideo", { host: domain }));
  expect(host.querySelector("a")?.getAttribute("aria-label")).toBe(ru("mediaOpen", { host: domain }));
  expect(host.querySelector("video")).toBeNull();
  await act(async () => consent?.click());
  expect(host.querySelector("video")?.getAttribute("aria-label")).toBe("Author video title");
  expect(host.querySelector("track")?.getAttribute("label")).toBe(ru("mediaCaptions"));
  expect(host.textContent).toContain(ru("mediaRemoveCaptions"));
  await act(async () => openMediaPicker(editor, "image"));
  const picker = document.querySelector('[role="dialog"]');
  expect(picker?.textContent).toContain(ru("mediaImage"));
  expect(picker?.textContent).toContain(ru("mediaAlt"));
  expect(picker?.textContent).toContain(ru("mediaConsent"));
  expect(editor.getJSON()).toEqual(initial);
});

it("inserts media from pasted files without replacing text entered while an upload is in flight", async () => {
  await render([{ type: "paragraph", content: [{ type: "text", text: "Before" }] }], undefined, true);
  let resolveUpload!: (asset: unknown) => void;
  api.post.mockReturnValue(
    new Promise((resolve) => {
      resolveUpload = resolve;
    }),
  );
  const key = [...wikiKey(scope), "assets", "page"];
  client.setQueryData(key, []);
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", {
    value: {
      files: [new File(["img"], "demo.png", { type: "image/png" })],
      getData: () => "",
    },
  });
  await act(async () => {
    editor.commands.setTextSelection(7);
    editor.view.dom.dispatchEvent(paste);
  });
  expect(paste.defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(api.post).toHaveBeenCalledOnce());
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Uploading 1 file…");
  expect(client.isMutating({ mutationKey: key })).toBe(1);
  await act(async () => {
    editor.commands.insertContentAt(1, "New ");
    resolveUpload({
      id: "file",
      filename: "demo.png",
      mimeType: "image/png",
      size: 3,
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(editor.state.doc.firstChild?.textContent).toBe("New Before");
  expect(editor.getJSON().content?.[1]?.attrs?.src).toBe(local);
});

it("keeps viewer captions in the document and does not request another host", async () => {
  await render([
    {
      type: "video",
      attrs: {
        src: "https://media.example/player.mp4",
        captions: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello",
      },
    },
  ]);
  expect(host.querySelector("track")).toBeNull();
  await act(async () => host.querySelector("button")?.click());
  expect(host.querySelector('track[kind="captions"]')?.getAttribute("src")).toMatch(/^data:text\/vtt/);
});

it("opens a media picker without changing the document", async () => {
  await render([{ type: "paragraph" }], undefined, true);
  const initial = editor.getJSON();
  await act(async () => {
    openMediaPicker(editor, "image");
  });
  expect(document.querySelector('[role="dialog"] input[type="url"]')).not.toBeNull();
  expect(editor.getJSON()).toEqual(initial);
});

it("keeps the document untouched and reports a failed file drop", async () => {
  await render([{ type: "paragraph", content: [{ type: "text", text: "Keep me" }] }], undefined, true);
  const initial = editor.getJSON();
  vi.spyOn(editor.view, "posAtCoords").mockReturnValue({
    pos: 1,
    inside: 0,
    affinity: 0,
  });
  api.post.mockRejectedValue(new Error("Upload unavailable"));
  const drop = new MouseEvent("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", {
    value: {
      files: [new File(["note"], "note.txt", { type: "text/plain" })],
      types: ["Files"],
      getData: () => "",
    },
  });
  await act(async () => {
    editor.view.dom.dispatchEvent(drop);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(drop.defaultPrevented).toBe(true);
  expect(api.post).toHaveBeenCalledOnce();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Upload failed");
  expect(editor.getJSON()).toEqual(initial);
});
