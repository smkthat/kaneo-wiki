// Adapted from Kaneo's task-item-with-checkbox.tsx @ 91e5d74f (MIT).

import { useWikiT } from "../../hooks/use-wiki-t.js";
import { KaneoTaskItem } from "@local/kaneo-editor";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { Checkbox } from "./kaneo-checkbox.js";
import { checkboxLabel } from "./node-labels.js";

function TaskItemNodeView({ editor, node, updateAttributes }: NodeViewProps) {
  const t = useWikiT();
  const checked = Boolean(node.attrs.checked);
  const isEditable = editor.isEditable;

  return (
    <NodeViewWrapper as="li" data-type="taskItem" data-checked={checked ? "true" : "false"}>
      <div contentEditable={false} className="kaneo-task-item-checkbox">
        <Checkbox
          checked={checked}
          disabled={!isEditable}
          aria-label={checkboxLabel(t, node)}
          onCheckedChange={(value) => {
            if (!editor.isEditable) return;
            updateAttributes({ checked: value === true });
          }}
        />
      </div>
      <NodeViewContent as="div" />
    </NodeViewWrapper>
  );
}

export const TaskItemWithCheckbox = KaneoTaskItem.extend({
  addNodeView() {
    return ReactNodeViewRenderer(TaskItemNodeView, {
      attrs: { role: "presentation" },
    });
  },
});
