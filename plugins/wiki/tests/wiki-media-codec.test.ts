import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, serializeWikiMarkdown } from "../src/shared/document/markdown.js";

it("round-trips local media, captions, embeds and resized players without a browser", () => {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const path = "/api/plugins/wiki/projects/project/pages/page/assets/file/download";
  const doc = editor.schema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "image", attrs: { src: path, alt: "Diagram", width: 280 } },
      {
        type: "video",
        attrs: {
          src: path,
          title: "Demo",
          width: 480,
          captions: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello",
        },
      },
      { type: "audio", attrs: { src: "https://media.example/audio.mp3" } },
      { type: "twitch", attrs: { src: "https://www.twitch.tv/videos/123" } },
      { type: "youtube", attrs: { src: "https://youtu.be/0123456789a" } },
      {
        type: "embedBlock",
        attrs: { url: "https://slides.example/embed", mode: "embed" },
      },
    ],
  });
  const source = serializeWikiMarkdown(editor, doc);
  expect(source).toContain(`[asset](<${path}>)`);
  expect(parseWikiMarkdown(editor, source).eq(doc)).toBe(true);
  editor.destroy();
});
