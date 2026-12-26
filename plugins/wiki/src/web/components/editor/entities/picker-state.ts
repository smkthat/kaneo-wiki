/** Track the entity picker range across editor transactions. */
import { type Editor, Extension, type Range } from "@tiptap/core";
import { type EditorState, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EntityDisplay, EntityKind } from "../../../../shared/document/entities/schema.js";

export type EntityPickerRequest =
  | { mode: "insert"; range: Range; kind?: EntityKind; display: EntityDisplay }
  | { mode: "mention"; range: Range; term: string };

type PickerState = {
  request: EntityPickerRequest | null;
  dismissed: number | null;
};
type Action = { type: "open"; request: EntityPickerRequest } | { type: "close" };

export const entityPickerKey = new PluginKey<PickerState>("wikiEntityPicker");

/** Permit an empty mention term immediately after a valid @ trigger. */
function mentionAtCursor(state: EditorState): EntityPickerRequest | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from, head } = selection;
  if (!$from.parent.inlineContent || $from.parent.type.spec.code || $from.marks().some(({ type }) => type.spec.code))
    return null;
  const before = $from.parent.textBetween(
    Math.max(0, $from.parentOffset - 82),
    $from.parentOffset,
    undefined,
    "\uFFFC",
  );
  const term = /(?:^|\s)@([^\uFFFC\n@]{0,80})$/u.exec(before)?.[1];
  if (term === undefined) return null;
  const from = head - term.length - 1;
  if (from > $from.start() && !/\s/u.test(state.doc.textBetween(from - 1, from, undefined, "\uFFFC"))) return null;
  return { mode: "mention", range: { from, to: head }, term };
}

export const EntityPickerExtension = Extension.create({
  name: "wikiEntityPicker",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<PickerState>({
        key: entityPickerKey,
        state: {
          init: () => ({ request: null, dismissed: null }),
          apply(tr, previous, oldState, state) {
            const action: Action | undefined = tr.getMeta(entityPickerKey);
            if (action?.type === "open") return { request: action.request, dismissed: null };
            if (action?.type === "close")
              return {
                request: null,
                dismissed: previous.request?.mode === "mention" ? previous.request.range.from : previous.dismissed,
              };
            const { request } = previous;
            if (request?.mode === "insert") {
              if (!tr.docChanged) return previous;
              const from = tr.mapping.map(request.range.from, 1);
              const to = tr.mapping.map(request.range.to, -1);
              // A coauthor can edit while the picker has focus.
              if (
                from > to ||
                !state.doc.slice(from, to).eq(oldState.doc.slice(request.range.from, request.range.to))
              ) {
                return { request: null, dismissed: null };
              }
              return {
                request: { ...request, range: { from, to } },
                dismissed: null,
              };
            }
            const canSuggest =
              editor.isEditable &&
              editor.isFocused &&
              (request?.mode === "mention" || (tr.docChanged && !tr.getMeta("uiEvent")));
            const mention = canSuggest ? mentionAtCursor(state) : null;
            const dismissed = previous.dismissed === null ? null : tr.mapping.map(previous.dismissed, 1);
            return {
              request: mention?.range.from !== dismissed ? mention : null,
              dismissed: mention?.range.from === dismissed ? dismissed : null,
            };
          },
        },
      }),
    ];
  },
});

export function openEntityPicker(editor: Editor, kind?: EntityKind, display?: EntityDisplay) {
  if (!editor.isEditable || editor.isDestroyed || !entityPickerKey.getState(editor.state)) return;
  const { from, to } = editor.state.selection;
  const request: EntityPickerRequest = {
    mode: "insert",
    range: { from, to },
    kind,
    display: display ?? (from === to ? "inline" : "link"),
  };
  editor.view.dispatch(
    editor.state.tr.setMeta(entityPickerKey, {
      type: "open",
      request,
    } satisfies Action),
  );
}

export function closeEntityPicker(editor: Editor) {
  if (editor.isDestroyed || !entityPickerKey.getState(editor.state)?.request) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(entityPickerKey, {
      type: "close",
    } satisfies Action),
  );
}
