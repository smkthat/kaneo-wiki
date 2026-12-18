import type { Node } from "@tiptap/pm/model";
import { entityNames, readEntity } from "../shared/document/entities/schema.js";

export type TaskOccurrence = {
  taskId: string;
  from: number;
  to: number;
  atom: boolean;
};

export function taskOccurrences(doc: Node) {
  const ranges: TaskOccurrence[] = [];
  let link: TaskOccurrence | undefined;
  doc.descendants((node, from) => {
    if (node.type.spec.code) return false;
    const atom =
      node.type.name === entityNames.card ||
      node.type.name === entityNames.mention ||
      node.type.name === entityNames.inline;
    const attrs = atom
      ? node.attrs
      : node.isText
        ? node.marks.find((mark) => mark.type.name === entityNames.link)?.attrs
        : null;
    const ref = attrs && readEntity(attrs);
    if (ref?.kind !== "task") return;
    const code = node.marks.some((mark) => mark.type.spec.code);
    const to = from + node.nodeSize;
    if (atom) {
      if (!code) ranges.push({ taskId: ref.id, from, to, atom });
      return;
    }
    // Track the whole mark, but count it only once it includes non-code text.
    if (link?.taskId === ref.id && link.to === from) link.to = to;
    else link = { taskId: ref.id, from, to, atom };
    if (!code && ranges.at(-1) !== link) ranges.push(link);
  });
  return ranges;
}

export type RelatedTask = { taskId: string; manual: boolean; count: number };

// The database returns manual IDs in task ID order.
export function taskRows(manualIds: string[], occurrences: TaskOccurrence[]) {
  const rows = new Map<string, RelatedTask>();
  for (const taskId of manualIds) rows.set(taskId, { taskId, manual: true, count: 0 });
  for (const { taskId } of occurrences) {
    const row = rows.get(taskId);
    if (row) row.count++;
    else rows.set(taskId, { taskId, manual: false, count: 1 });
  }
  return [...rows.values()];
}
