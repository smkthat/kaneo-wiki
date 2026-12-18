import type { ReactNode, Ref } from "react";

/** Callers own navigation, permissions and field semantics. */
export function RelatedListRow({
  title,
  leading,
  date,
  metadata,
  count,
  actions,
  rowRef,
  completed,
  kind = "task",
}: {
  title: ReactNode;
  leading?: ReactNode;
  date?: ReactNode;
  metadata?: ReactNode;
  count?: ReactNode;
  actions?: ReactNode;
  rowRef?: Ref<HTMLDivElement>;
  completed?: boolean;
  kind?: "task" | "document" | "attachment";
}) {
  return (
    <li>
      <div className="wiki-related-row" ref={rowRef} data-kind={kind} data-completed={completed || undefined}>
        {leading && <span className="wiki-related-leading">{leading}</span>}
        <div className="wiki-related-subject">{title}</div>
        {metadata && <span className="wiki-related-metadata">{metadata}</span>}
        {date && <span className="wiki-related-due">{date}</span>}
        {count && <span className="wiki-related-progress">{count}</span>}
        {actions && <span className="wiki-related-actions">{actions}</span>}
      </div>
    </li>
  );
}
