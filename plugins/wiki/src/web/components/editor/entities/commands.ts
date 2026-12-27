/** Edit entity references atomically in editors with different schema capabilities. */
import { type Editor, getMarkRange, type Range } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Selection, type Transaction } from "@tiptap/pm/state";
import { canCreateEntityDisplay } from "../../../../shared/document/entities/display-policy.js";
import {
  type EntityDisplay,
  type EntityReference,
  type EntityTranslator,
  entityNames,
  readEntity,
  referenceLabel,
} from "../../../../shared/document/entities/schema.js";

type ReplacementOptions = {
  replacing?: boolean;
  mentionSpace?: boolean;
  wasCard?: boolean;
  t?: EntityTranslator;
};

/** Inline references require one non-code text parent unless replacing a card or marking selected text. */
function acceptsRange(
  doc: Node,
  { from, to }: Range,
  display: EntityDisplay,
  { replacing, wasCard }: ReplacementOptions,
) {
  if (from < 0 || from > to || to > doc.content.size) return false;
  if (display === "card" || wasCard || (display === "link" && from !== to && !replacing)) return true;
  const start = doc.resolve(from);
  return start.sameParent(doc.resolve(to)) && start.parent.inlineContent && !start.parent.type.spec.code;
}

/** Replacing a block card with inline content requires a paragraph wrapper. */
function wrapReplacement(node: Node, wasCard: boolean) {
  return wasCard && node.isInline ? node.type.schema.nodes.paragraph?.create(null, node) : node;
}

/** Preserve surrounding formatting while excluding links and incompatible code marks. */
function insertReference(
  tr: Transaction,
  { from, to }: Range,
  entity: EntityReference,
  display: Exclude<EntityDisplay, "link">,
  { replacing, wasCard = false, mentionSpace }: ReplacementOptions,
) {
  const { doc } = tr;
  const type = doc.type.schema.nodes[entityNames[display]];
  if (!type) return;
  const marks = type.isInline
    ? doc
        .resolve(from)
        .marks()
        .filter(
          ({ type }) =>
            type.name !== "link" &&
            type.name !== entityNames.link &&
            !(replacing && entity.kind === "task" && type.spec.code),
        )
    : [];
  const replacement = wrapReplacement(type.create(entity, null, marks), wasCard);
  if (!replacement) return;
  tr.replaceRangeWith(from, to, replacement);
  const after = doc.textBetween(to, Math.min(to + 1, doc.content.size));
  if (mentionSpace && !/^\s/u.test(after)) tr.insertText(" ", tr.mapping.map(to, 1));
}

/** Mark authored text in place or generate a localized label for an empty selection or display change. */
function insertLink(
  tr: Transaction,
  { from, to }: Range,
  entity: EntityReference,
  { replacing, wasCard = false, t }: ReplacementOptions,
) {
  const { doc } = tr;
  const { schema } = doc.type;
  const mark = schema.marks[entityNames.link]?.create(entity);
  if (!mark) return;
  if (from === to || replacing) {
    const label = schema.text(referenceLabel(entity.kind, t), [mark]);
    const node = wrapReplacement(label, wasCard);
    if (node) tr.replaceRangeWith(from, to, node);
    return;
  }
  const link = schema.marks.link;
  doc.nodesBetween(from, to, (node, position, parent) => {
    if (!node.isText || !parent?.type.allowsMarkType(mark.type)) return;
    const start = Math.max(from, position);
    const end = Math.min(to, position + node.nodeSize);
    if (link) tr.removeMark(start, end, link);
    tr.addMark(start, end, mark);
  });
}

/** Dispatch only after the replacement and any trailing paragraph are valid. */
function replaceEntity(
  editor: Editor,
  range: Range,
  reference: EntityReference,
  display: EntityDisplay,
  options: ReplacementOptions,
) {
  const entity = readEntity(reference);
  if (!editor.isEditable || !entity || !canCreateEntityDisplay(entity.kind, display)) return false;
  const { doc, schema, tr } = editor.state;
  if (!acceptsRange(doc, range, display, options)) return false;

  if (display === "link") insertLink(tr, range, entity, options);
  else insertReference(tr, range, entity, display, options);
  if (!tr.docChanged) return false;
  if (display === "card" && tr.doc.lastChild?.type.name === entityNames.card) {
    const paragraph = schema.nodes.paragraph?.create();
    if (!paragraph) return false;
    tr.insert(tr.doc.content.size, paragraph);
  }
  const next = Math.min(tr.mapping.map(range.to, 1), tr.doc.content.size);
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

/** Resolve the marked range only when the editor supports Wiki links. */
export function entityMarkRange(editor: Editor, position: number, reference: EntityReference) {
  const mark = editor.schema.marks[entityNames.link];
  if (!mark) return;
  return getMarkRange(editor.state.doc.resolve(position), mark, reference) ?? undefined;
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
