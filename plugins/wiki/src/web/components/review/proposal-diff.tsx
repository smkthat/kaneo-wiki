/** Display navigable differences between a proposal's base and its proposed or published text. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Revision } from "../../../contracts.js";
import { compareRevisions } from "../../lib/comparison/revision-diff.js";
import { translateChange } from "../comparison/translations.js";
import { SourceDownload } from "../editor/source-download.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";

/** Keep the nearest available change selected when the same proposal refreshes. */
export function ProposalDiff({
  review,
  baseRevision,
  baseContent,
  content,
  published,
  baseOriginalContent,
  originalContent,
}: {
  review: ReviewData;
  baseRevision: number;
  baseContent: string;
  content: string;
  published?: boolean;
  baseOriginalContent?: string;
  originalContent?: string;
}) {
  const t = useWikiT();
  const ref = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const [cursor, setCursor] = useState(0);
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
  const position = Math.min(cursor, Math.max(0, count - 1));
  const change = diff.changes[position];
  if (cursor !== position) setCursor(position);

  // Move focus before React removes the arrows, only if the reviewer was using them.
  const navigation = useCallback((controls: HTMLSpanElement | null) => {
    if (!controls) return;
    return () => {
      if (controls.contains(document.activeElement)) progress.current?.focus({ preventScroll: true });
    };
  }, []);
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
  }, [diff, position]);
  return (
    <section className="wiki-review-diff" ref={ref}>
      <div className="wiki-review-row">
        <span aria-live="polite" ref={progress} tabIndex={-1}>
          {change !== undefined
            ? t("comparisonProgress", {
                kind: translateChange(t, change),
                current: position + 1,
                total: count,
              })
            : t("comparisonNoContent")}
        </span>
        {count > 1 && (
          <span className="wiki-review-row" ref={navigation}>
            <Button
              type="button"
              aria-label={t("comparisonPrevious")}
              size="icon-xs"
              variant="ghost"
              onClick={() => setCursor((position + count - 1) % count)}
            >
              <ArrowUp size={14} />
            </Button>
            <Button
              type="button"
              aria-label={t("comparisonNext")}
              size="icon-xs"
              variant="ghost"
              onClick={() => setCursor((position + 1) % count)}
            >
              <ArrowDown size={14} />
            </Button>
          </span>
        )}
      </div>
      <div className="wiki-review-versions">
        {(["before", "after"] as const).map((side) => {
          const original = side === "before" ? baseOriginalContent : published ? undefined : originalContent;
          return (
            <div key={side} className="wiki-review-version" data-side={side}>
              <h4>
                {side === "before"
                  ? t("reviewOriginal", { revision: baseRevision })
                  : published
                    ? t("reviewPublished")
                    : t("reviewProposed")}
              </h4>
              {original !== undefined && (
                <SourceDownload source={original} revision={side === "before" ? baseRevision : undefined} original />
              )}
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
          );
        })}
      </div>
    </section>
  );
}
