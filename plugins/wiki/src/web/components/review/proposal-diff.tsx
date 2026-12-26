/** Display navigable differences between a proposal's base and its proposed or published text. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Revision } from "../../../contracts.js";
import { compareRevisions } from "../../lib/comparison/revision-diff.js";
import { translateChange } from "../comparison/translations.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";

/** Keep the text fallback when a refreshed comparison has no change at the saved position. */
export function ProposalDiff({
  review,
  baseRevision,
  baseContent,
  content,
  published,
}: {
  review: ReviewData;
  baseRevision: number;
  baseContent: string;
  content: string;
  published?: boolean;
}) {
  const t = useWikiT();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const diff = useMemo(() => {
    const snapshot: Revision = {
      title: "",
      content: baseContent,
      revision: baseRevision,
      authorId: null,
      createdAt: "",
      materials: null,
      restoredFrom: null,
    };
    return compareRevisions(snapshot, {
      ...snapshot,
      content,
    });
  }, [baseRevision, baseContent, content]);
  const count = diff.changes.length;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      for (const body of ref.current?.querySelectorAll(".wiki-review-version") ?? []) {
        for (const previous of body.querySelectorAll("[data-history-active]"))
          previous.removeAttribute("data-history-active");
        const item = body.querySelector<HTMLElement>(`[data-wiki-change="${position}"]`);
        if (item) {
          item.setAttribute("data-history-active", "");
          item.scrollIntoView?.({ block: "center", inline: "nearest" });
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [position]);
  return (
    <section className="wiki-review-diff" ref={ref}>
      <div className="wiki-review-row">
        <span aria-live="polite">
          {count
            ? t("comparisonProgress", {
                kind: translateChange(t, diff.changes[position] ?? "Text"),
                current: position + 1,
                total: count,
              })
            : t("comparisonNoContent")}
        </span>
        {count > 1 && (
          <>
            <Button
              type="button"
              aria-label={t("comparisonPrevious")}
              size="icon-xs"
              variant="ghost"
              onClick={() => setPosition((position + count - 1) % count)}
            >
              <ArrowUp size={14} />
            </Button>
            <Button
              type="button"
              aria-label={t("comparisonNext")}
              size="icon-xs"
              variant="ghost"
              onClick={() => setPosition((position + 1) % count)}
            >
              <ArrowDown size={14} />
            </Button>
          </>
        )}
      </div>
      <div className="wiki-review-versions">
        {(["before", "after"] as const).map((side) => (
          <div key={side} className="wiki-review-version" data-side={side}>
            <h4>
              {side === "before"
                ? t("reviewOriginal", { revision: baseRevision })
                : published
                  ? t("reviewPublished")
                  : t("reviewProposed")}
            </h4>
            {diff[side].source ? (
              <pre>
                {diff[side].source?.map((part) =>
                  part.change === undefined ? (
                    part.text
                  ) : (
                    <span key={part.change} data-wiki-change={part.change}>
                      {part.text}
                    </span>
                  ),
                )}
              </pre>
            ) : (
              <WikiEditor
                scope={review.scope}
                pageId={review.page.id}
                revision={side === "after" && published ? review.page.revision : baseRevision}
                editable={false}
                value={side === "before" ? baseContent : content}
                decorations={diff[side].decorations}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
