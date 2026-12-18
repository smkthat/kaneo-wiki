import { type Editor, getMarkRange, type Range } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";
import {
  type EntityDisplay,
  type EntityReference,
  type EntityTranslator,
  entityNames,
  readEntity,
  referenceLabel,
} from "../../../../shared/document/entities/schema.js";

function replaceEntity(
  editor: Editor,
  range: Range,
  reference: EntityReference,
  display: EntityDisplay,
  {
    replacing = false,
    mentionSpace = false,
    wasCard = false,
    t,
  }: {
    replacing?: boolean;
    mentionSpace?: boolean;
    wasCard?: boolean;
    t?: EntityTranslator;
  },
) {
  const entity = readEntity(reference);
  if (!editor.isEditable || !entity) return false;
  const { from, to } = range;
  const { doc, schema, tr } = editor.state;
  if (from < 0 || from > to || to > doc.content.size) return false;
  const start = doc.resolve(from);
  const end = doc.resolve(to);
  const inText = start.sameParent(end) && start.parent.inlineContent && !start.parent.type.spec.code;
  const markSelection = display === "link" && from !== to && !replacing;
  if (!inText && display !== "card" && !wasCard && !markSelection) return false;

  if (display === "link") {
    const mark = schema.marks[entityNames.link].create(entity);
    if (from === to || replacing) {
      const label = schema.text(referenceLabel(entity.kind, t), [mark]);
      const node = wasCard ? schema.nodes.paragraph.create(null, label) : label;
      tr.replaceRangeWith(from, to, node);
    } else {
      const link = schema.marks.link;
      doc.nodesBetween(from, to, (node, position, parent) => {
        if (!node.isText || !parent?.type.allowsMarkType(mark.type)) return;
        const start = Math.max(from, position);
        const end = Math.min(to, position + node.nodeSize);
        if (link) tr.removeMark(start, end, link);
        tr.addMark(start, end, mark);
      });
    }
  } else {
    const type = schema.nodes[entityNames[display]];
    const marks = type.isInline
      ? start
          .marks()
          .filter(
            ({ type }) =>
              type.name !== "link" &&
              type.name !== entityNames.link &&
              !(replacing && entity.kind === "task" && type.spec.code),
          )
      : [];
    const node = type.create(entity, null, marks);
    const replacement = wasCard && type.isInline ? schema.nodes.paragraph.create(null, node) : node;
    tr.replaceRangeWith(from, to, replacement);
    const after = doc.textBetween(to, Math.min(to + 1, doc.content.size));
    if (mentionSpace && !/^\s/u.test(after)) tr.insertText(" ", tr.mapping.map(to, 1));
  }
  if (!tr.docChanged) return false;
  if (display === "card" && tr.doc.lastChild?.type.name === entityNames.card) {
    tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
  }
  const next = Math.min(tr.mapping.map(to, 1), tr.doc.content.size);
  tr.setSelection(Selection.near(tr.doc.resolve(next), 1));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

export function applyEntity(
  editor: Editor,
  range: Range,
  reference: EntityReference,
  display: EntityDisplay,
  options: { mentionSpace?: boolean; t?: EntityTranslator } = {},
) {
  return replaceEntity(editor, range, reference, display, options);
}

export function entityMarkRange(editor: Editor, position: number, reference: EntityReference) {
  return (
    getMarkRange(editor.state.doc.resolve(position), editor.schema.marks[entityNames.link], reference) ?? undefined
  );
}

export function switchEntityDisplay(
  editor: Editor,
  range: Range,
  reference: EntityReference,
  fromDisplay: EntityDisplay,
  toDisplay: EntityDisplay,
  t?: EntityTranslator,
) {
  if (fromDisplay === toDisplay) return false;
  if (fromDisplay === "link") {
    const current = entityMarkRange(editor, range.from, reference);
    if (!current || current.from !== range.from || current.to !== range.to) return false;
  } else {
    const node = editor.state.doc.nodeAt(range.from);
    if (
      node?.type.name !== entityNames[fromDisplay] ||
      node.nodeSize !== range.to - range.from ||
      node.attrs.kind !== reference.kind ||
      node.attrs.id !== reference.id
    )
      return false;
  }
  return replaceEntity(editor, range, reference, toDisplay, {
    replacing: true,
    t,
    wasCard: fromDisplay === "card",
  });
}
