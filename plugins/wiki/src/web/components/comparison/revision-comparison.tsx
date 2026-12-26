/** Render navigable differences between saved revisions. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ArrowLeftRight, ChevronDown, ChevronUp, CodeXml } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Revision } from "../../../contracts.js";
import { revealDetails } from "../editor/reveal-details.js";
import { WikiSelect } from "../panel-controls.js";
import { compareRevisions } from "../../lib/comparison/revision-diff.js";
import { type PreviewContext, RevisionPreview } from "./revision-preview.js";
import { translateChange } from "./translations.js";

/** Keep the selected change in sync with both revision panes. */
export function RevisionComparison({
  selected,
  baseline,
  options,
  onBaseline,
  onSwap,
  ...context
}: PreviewContext & {
  selected: Revision;
  baseline: Revision;
  options: { label: string; value: string }[];
  onBaseline: (id: number) => void;
  onSwap: () => void;
}) {
  const t = useWikiT();
  const [asSource, setAsSource] = useState(false);
  const diff = useMemo(() => compareRevisions(baseline, selected, asSource), [baseline, selected, asSource]);
  const panes = useRef<HTMLDivElement>(null);
  const pair = `${baseline.revision}-${selected.revision}-${asSource}`;
  const [cursor, setCursor] = useState({ pair, index: 0 });
  const total = diff.changes.length;
  const current = useMemo(
    () => (cursor.pair === pair && cursor.index < total ? cursor : { pair, index: 0 }),
    [cursor, pair, total],
  );
  const activeChange = diff.changes[current.index];
  function move(delta: number) {
    setCursor({ pair, index: (current.index + delta + total) % total });
  }
  useEffect(() => {
    if (!total) return;
    const frame = requestAnimationFrame(() => {
      if (!panes.current) return;
      const root = panes.current;
      for (const element of root.querySelectorAll("[data-history-active]"))
        element.removeAttribute("data-history-active");
      for (const pane of root.querySelectorAll(".wiki-history-body")) {
        const items = pane.querySelectorAll<HTMLElement>(`[data-wiki-change="${current.index}"]`);
        for (const item of items) {
          revealDetails(item, pane);
          item.dataset.historyActive = "";
        }
        items[0]?.scrollIntoView?.({ block: "center", inline: "nearest" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [current, total]);
  return (
    <>
      <div className="wiki-history-controls">
        <div className="wiki-history-pair">
          <WikiSelect
            label={t("comparisonBaseline")}
            hideLabel
            placeholder={t("comparisonRevision")}
            options={options}
            value={String(baseline.revision)}
            onChange={(value) => {
              if (value) onBaseline(Number(value));
            }}
          />
          <Button
            aria-label={t("comparisonSwap")}
            title={t("comparisonSwap")}
            onClick={onSwap}
            type="button"
            variant="ghost"
            size="icon-sm"
          >
            <ArrowLeftRight size={14} />
          </Button>
          <strong>{t("revision", { number: selected.revision })}</strong>
          <Button
            type="button"
            aria-label={t("comparisonSource")}
            title={t("comparisonSource")}
            aria-pressed={asSource}
            variant={asSource ? "secondary" : "ghost"}
            size="icon-sm"
            onClick={() => setAsSource(!asSource)}
          >
            <CodeXml size={15} />
          </Button>
        </div>
        {activeChange !== undefined ? (
          <div className="wiki-history-navigation">
            <span aria-live="polite" aria-atomic="true">
              {t("comparisonProgress", {
                kind: translateChange(t, activeChange),
                current: current.index + 1,
                total,
              })}
            </span>
            <Button
              aria-label={t("comparisonPrevious")}
              title={t("comparisonPrevious")}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => move(-1)}
            >
              <ChevronUp size={15} />
            </Button>
            <Button
              aria-label={t("comparisonNext")}
              title={t("comparisonNext")}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => move(1)}
            >
              <ChevronDown size={15} />
            </Button>
          </div>
        ) : (
          <span className="wiki-panel-meta" role="status">
            {baseline.materials && selected.materials ? t("comparisonNoChanges") : t("comparisonNoContent")}
          </span>
        )}
      </div>
      <div className="wiki-history-panes" ref={panes} key={pair}>
        <RevisionPreview {...context} side="before" value={baseline} diff={diff.before} />
        <RevisionPreview {...context} side="after" value={selected} diff={diff.after} />
      </div>
    </>
  );
}
