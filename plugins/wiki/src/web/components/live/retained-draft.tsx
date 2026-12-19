import { registerLeaveGuard, clearLeaveGuard } from "../../lib/navigation.js";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import { useEffect, type RefObject, useState } from "react";
import * as Y from "yjs";
import { joinMergedSource, splitWikiSource } from "../../../domain/source-body.js";
import {
  inspectWikiSource,
  serializeWikiMarkdown,
  serializeWikiDirectives,
} from "../../../shared/document/markdown-codec.js";
import { requireValid } from "../../../shared/document/wiki-directive.js";
import type { LeaveGuard } from "../../lib/navigation.js";
import { reviewCodec } from "../review/codec.js";
import { WikiConfirm } from "../panel-controls.js";
import { decode, discardPendingSession, type Recovery } from "../../lib/live/session.js";

export function downloadDraft(
  editor: Editor,
  doc: Node,
  savedSource: string,
  labelSource: string | undefined,
  title: string,
) {
  const saved = splitWikiSource(savedSource);
  const prefix = labelSource === undefined ? saved.prefix : splitWikiSource(labelSource).prefix;
  const body = inspectWikiSource(editor, saved.body).eq(doc) ? saved.body : serializeWikiMarkdown(editor, doc);
  const source = joinMergedSource(prefix, body) ?? joinMergedSource(prefix, serializeWikiDirectives(editor, doc));
  requireValid(source !== null);
  const url = URL.createObjectURL(
    new Blob([source], {
      type: "text/markdown;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 90)}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function RetainedDraft({
  draftKey,
  draft,
  guard,
  onLeave,
  onCancel,
}: {
  draftKey: string;
  draft: Recovery;
  guard: RefObject<LeaveGuard | null>;
  onLeave: () => void;
  onCancel: () => void;
}) {
  const t = useWikiT();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  useEffect(() => {
    const handler = {
      messageKey: "liveLeave" as const,
      discard: () => {
        discardPendingSession(draftKey, draft);
        onLeave();
      },
    };
    return registerLeaveGuard(guard, handler);
  }, [draftKey, draft, guard, onLeave]);
  function download() {
    const editor = reviewCodec();
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, decode(draft.open.update));
      const body = yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment("default"), editor.schema);
      downloadDraft(editor, body, draft.open.page.content, draft.labels?.source, draft.title || t("liveDraft"));
    } finally {
      doc.destroy();
      editor.destroy();
    }
  }
  return (
    <div className="wiki-panel-notice">
      <p role="alert">{t("liveManualRecovery")}</p>
      <p>{draft.title}</p>
      <Button type="button" size="sm" onClick={download}>
        {t("liveDownload")}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={(event) => setTrigger(event.currentTarget)}>
        {t("liveDiscardLeave")}
      </Button>
      <WikiConfirm
        open={!!trigger}
        destructive
        title={t("liveDiscard")}
        confirmLabel={t("liveDiscardLeave")}
        returnFocus={trigger}
        onOpenChange={(open) => {
          if (!open) setTrigger(null);
        }}
        onConfirm={() => {
          discardPendingSession(draftKey, draft);
          clearLeaveGuard(guard);
          onCancel();
        }}
      />
    </div>
  );
}
