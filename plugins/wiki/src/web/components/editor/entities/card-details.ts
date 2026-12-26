/** Request additional card details only for visible cards and enabled fields. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { CardView, CustomField } from "../../../../card-preferences.js";
import { authorizedRead, wikiKey } from "../../../lib/wiki-data.js";
import { fetchCardColumns, fetchCardLabels, fetchCardValues, fetchDeferredText } from "./card-data.js";
import { type EntityContext, queryOptions, useEntityRecord } from "./context.js";
import type { EntityRecord } from "./data.js";

/** Keep optional reads disabled until an observer entry confirms visibility. */
export function useCardVisibility() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting === true));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

function useCardQuery<T>(context: EntityContext, key: unknown[], enabled: boolean, read: () => Promise<T>) {
  const query = useQuery({
    ...queryOptions,
    // Stop observing the old selection immediately. gcTime is zero.
    queryKey: [...wikiKey(context.scope), "entity-detail", ...key, enabled],
    enabled,
    queryFn: () => authorizedRead(read()),
  });
  return {
    value: enabled && query.isSuccess && query.isFetchedAfterMount ? query.data : null,
    pending: enabled && !query.isError && !query.isFetchedAfterMount,
  };
}

/** Load the column first and opt into labels, assignees and custom values according to the view. */
export function useTaskDetails(
  context: EntityContext,
  task: EntityRecord,
  visible: boolean,
  view: CardView,
  fields: CustomField[],
): EntityRecord {
  const {
    scope,
    apis: { kaneo },
  } = context;
  const { id } = task;
  const columns = useCardQuery(context, ["columns"], visible, () => fetchCardColumns(kaneo, scope.projectId));
  const column = columns.value?.find(({ slug }) => slug === task.status);
  const completed = columns.value?.length
    ? column?.isFinal === true
    : task.status === "done" || task.status === "archived";
  const extra = visible && (view.visible.done || (!columns.pending && !completed));
  const ids = fields
    .filter(({ id }) => view.visible[`custom:${id}`])
    .map(({ id }) => id)
    .sort();
  const labels = useCardQuery(context, ["labels", id], extra && view.visible.labels === true, () =>
    fetchCardLabels(kaneo, scope.workspaceId, id),
  );
  const values = useCardQuery(context, ["values", id, ids], extra && ids.length > 0, () =>
    fetchCardValues(kaneo, id, ids),
  );
  const text = useCardQuery(context, ["excerpt", id], extra && view.lines > 0 && !!task.descriptionDeferred, () =>
    fetchDeferredText(kaneo, id),
  );
  const member = useEntityRecord(
    context,
    { kind: "user", id: task.assigneeId ?? "" },
    visible && view.visible.person === true && !!task.assigneeId,
  );
  return {
    ...task,
    completed,
    columnName: column?.name,
    assignee: member.item?.title ?? task.assignee,
    image: member.item?.image,
    labels: labels.value ?? undefined,
    values: values.value ?? undefined,
    excerpt: task.descriptionDeferred ? (text.value ?? undefined) : task.excerpt,
  };
}

/** Resolve only requested author and parent references. */
export function usePageDetails(
  context: EntityContext,
  page: EntityRecord,
  visible: boolean,
  view: CardView,
): EntityRecord {
  const author = useEntityRecord(
    context,
    { kind: "user", id: page.authorId ?? "" },
    visible && view.visible.author === true && !!page.authorId,
  );
  const parent = useEntityRecord(
    context,
    { kind: "page", id: page.parentId ?? "" },
    visible && view.visible.parent === true && !!page.parentId && page.parentId !== page.id,
  );
  return { ...page, author: author.item?.title, parent: parent.item?.title };
}
