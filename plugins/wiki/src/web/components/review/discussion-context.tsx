import { splitWikiSource } from "../../../domain/source-body.js";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { parseWikiMarkdown } from "../../../shared/document/markdown.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";
import { useEffect, useMemo, useRef } from "react";
import { anchorHighlights } from "./anchors.js";
import { reviewCodec } from "./codec.js";

export function DiscussionContext({
  review,
  active,
  select,
}: {
  review: ReviewData;
  active?: string;
  select: (id: string) => void;
}) {
  const t = useWikiT();
  const { page, scope, threads } = review;
  const root = useRef<HTMLDivElement>(null);
  const decorations = useMemo(() => {
    const editor = reviewCodec();
    try {
      const boundary = splitWikiSource(page.content);
      if (boundary.kind === "ambiguous") return undefined;
      const doc = parseWikiMarkdown(editor, boundary.body);
      return anchorHighlights(doc, threads, page.revision, active);
    } catch {
      return undefined;
    } finally {
      editor.destroy();
    }
  }, [threads, page.revision, page.content, active]);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      root.current?.querySelector(".wiki-comment-active")?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return (
    <section
      className="wiki-review-context"
      ref={root}
      aria-label={t("reviewPublishedPage")}
      onClickCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        const mark = event.target.closest<HTMLElement>("[data-wiki-thread]");
        if (mark?.dataset.wikiThread) select(mark.dataset.wikiThread);
      }}
    >
      <h3>{page.title}</h3>
      <WikiEditor
        key={page.revision}
        value={page.content}
        scope={scope}
        pageId={page.id}
        revision={page.revision}
        decorations={decorations}
        editable={false}
      />
    </section>
  );
}
