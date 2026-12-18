import { useWikiT } from "../../hooks/use-wiki-t.js";
import { Pin, Search, X } from "lucide-react";
import type { RelatedTask } from "../../../domain/task-occurrences.js";
import { useCardPreferences } from "../cards/preferences.js";
import { LoadState, WikiButton } from "../primitives.js";
import { useCardVisibility, useTaskDetails } from "../editor/entities/card-details.js";
import { cardFields } from "../editor/entities/card-fields.js";
import { type EntityContext, useEntityRecord } from "../editor/entities/context.js";
import type { EntityRecord } from "../editor/entities/data.js";
import { RelatedListRow } from "./related-list-row.js";

type Props = {
  row: RelatedTask;
  context: EntityContext;
  canWrite: boolean;
  pending: boolean;
  onPin: () => void;
  onFind: (button: HTMLButtonElement) => void;
  canFind: boolean;
};
export function LinkedTaskRow(props: Props) {
  const record = useEntityRecord(props.context, {
    kind: "task",
    id: props.row.taskId,
  });
  if (record.retry)
    return (
      <li>
        <LoadState error retry={record.retry} />
      </li>
    );
  return record.item ? <TaskRow {...props} item={record.item} /> : null;
}
function TaskRow({ row, context, canWrite, pending, onPin, onFind, item, canFind }: Props & { item: EntityRecord }) {
  const t = useWikiT();
  const { views, loading, priorityStyle, articleVisible } = useCardPreferences();
  const { ref, visible } = useCardVisibility();
  // Related rows need final-column state, but no article card details.
  const view = {
    ...views.task,
    lines: 0 as const,
    visible: {
      number: true,
      priority: true,
      due: true,
      labels: false,
      person: false,
      done: true,
    },
  };
  const task = useTaskDetails(context, item, articleVisible && visible && !loading, view, []);
  const cells = cardFields(task, view, [], priorityStyle, t, false);
  const hasLeading = cells.has("number") || cells.has("priority");
  const label = t(row.count ? (row.manual ? "unpinRelatedTask" : "pinRelatedTask") : "unlinkRelatedTask", {
    title: item.title,
  });
  const PinIcon = row.count ? Pin : X;
  return (
    <RelatedListRow
      rowRef={ref}
      completed={task.completed}
      leading={
        hasLeading ? (
          <>
            {cells.get("number")}
            {cells.get("priority")}
          </>
        ) : undefined
      }
      title={
        <button
          className="wiki-related-title"
          type="button"
          title={item.title}
          onClick={() => context.openTask(item.id)}
        >
          {item.title}
        </button>
      }
      date={cells.get("due")}
      count={
        row.count > 0 ? (
          <WikiButton
            type="button"
            variant="ghost"
            size="xs"
            title={t("findRelatedTask", { title: item.title })}
            aria-label={t("findRelatedTaskCount", {
              title: item.title,
              count: row.count,
            })}
            disabled={!canFind}
            onClick={(event) => onFind(event.currentTarget)}
          >
            <Search />
            {row.count}
          </WikiButton>
        ) : undefined
      }
      actions={
        canWrite ? (
          <WikiButton
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={label}
            title={label}
            aria-pressed={row.count ? row.manual : undefined}
            disabled={pending}
            onClick={onPin}
          >
            <PinIcon fill={row.count && row.manual ? "currentColor" : "none"} />
          </WikiButton>
        ) : undefined
      }
    />
  );
}
