import { readTags } from "../../domain/tags.js";
import { splitWikiSource } from "../../domain/source-body.js";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import { useEffect, useMemo, useState } from "react";
import { MAX_CONTENT_LENGTH, type WikiPage } from "../../contracts.js";
import type { ReviewSuggestion } from "../../review.js";
import { inspectWikiSource } from "../editor/markdown-codec.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import type { ReviewData } from "./data.js";
import { MessageField } from "./message.js";
import { proposalMarks, reviewCodec, splitProposals } from "./model.js";
import { ProposalDiff } from "./proposal-diff.js";

const leafLabels: Record<string, string> = {
  horizontalRule: "editorDivider",
  hardBreak: "reviewLineBreak",
  emoji: "editorEmoji",
  inlineMath: "editorInlineMath",
  blockMath: "editorMathBlock",
  image: "editorImage",
  audio: "editorAudio",
  video: "editorVideo",
  youtube: "editorYouTube",
  twitch: "editorTwitch",
  embedBlock: "editorEmbed",
  attachmentCard: "mediaFile",
  kaneoIssueLink: "comparisonTask",
  wikiEntityInline: "entityInline",
  wikiEntityMention: "entityMention",
  wikiEntityCard: "entityCard",
};

export function Propose({
  review,
  base,
  initial,
  setDirty,
  onSent,
}: {
  review: ReviewData;
  base: WikiPage;
  initial?: ReviewSuggestion;
  setDirty: (dirty: boolean) => void;
  onSent: (id: string) => void;
}) {
  const t = useT();
  const [content, change] = useState(initial?.content ?? base.content);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState(false);
  const [atomic, setAtomic] = useState(false);
  const [codec] = useState(reviewCodec);
  useEffect(() => () => codec.destroy(), [codec]);
  const original = useMemo(() => {
    try {
      return inspectWikiSource(codec, splitWikiSource(base.content).body);
    } catch {
      return null;
    }
  }, [base.content, codec]);
  const draft = useMemo(() => {
    if (!original || content === base.content) return original;
    try {
      readTags(content);
      return inspectWikiSource(codec, splitWikiSource(content).body);
    } catch {
      return null;
    }
  }, [content, original, codec, base.content]);
  const decorations = useMemo(
    () =>
      original && draft ? proposalMarks(original, draft, (type) => t(leafLabels[type] ?? "reviewObject")) : undefined,
    [original, draft, t],
  );

  const invalid =
    !draft ||
    (!!original?.eq(draft) && splitWikiSource(content).prefix === splitWikiSource(base.content).prefix) ||
    Array.from(content).length > MAX_CONTENT_LENGTH;
  function submit() {
    if (review.pending || invalid) return;
    const contents = atomic ? [content] : splitProposals(base.content, content);
    const data = {
      baseRevision: base.revision,
      note: note.trim(),
      groupId: crypto.randomUUID(),
    };
    review
      .save((api, path) =>
        contents.length > 1
          ? api.post(`${path}/suggestions/batch`, { ...data, contents })
          : api.post(`${path}/suggestions`, { ...data, content }),
      )
      .then(
        (result) => {
          const { id, ids } = result as { id?: string; ids?: string[] };
          setDirty(false);
          onSent(id ?? ids?.[0] ?? "");
        },
        () => {},
      );
  }
  return (
    <>
      <div className="wiki-review-notice">
        <span>{t("reviewSuggesting", { revision: base.revision })}</span>
        {review.page.revision !== base.revision && <strong>{t("reviewPublishedChanged")}</strong>}
        <Button
          type="button"
          size="xs"
          variant="outline"
          aria-pressed={preview}
          disabled={!preview && invalid}
          onClick={() => setPreview(!preview)}
        >
          {preview ? t("reviewEditProposal") : t("reviewPreview")}
        </Button>
      </div>
      {preview ? (
        <ProposalDiff review={review} baseRevision={base.revision} baseContent={base.content} content={content} />
      ) : (
        <div className="wiki-review-draft" inert={review.pending}>
          <WikiEditor
            editable
            scope={review.scope}
            pageId={base.id}
            revision={base.revision}
            decorations={decorations}
            value={content}
            onChange={(value) => {
              change(value);
              setDirty(value !== base.content || !!note.trim());
            }}
          />
        </div>
      )}
      <footer className="wiki-review-note" inert={review.pending}>
        <MessageField
          label={t("reviewNote")}
          names={review.names}
          value={note}
          onChange={(value) => {
            setNote(value);
            setDirty(content !== base.content || !!value.trim());
          }}
          onSubmit={submit}
        />
        <div className="wiki-review-row">
          <label>
            <input type="checkbox" checked={atomic} onChange={(event) => setAtomic(event.target.checked)} />{" "}
            {t("reviewKeepTogether")}
          </label>
          {invalid && content !== base.content && (
            <small>
              {!draft
                ? t("reviewUnsupportedMarkdown")
                : original?.eq(draft)
                  ? t("reviewNoChanges")
                  : t("reviewTooLarge")}
            </small>
          )}
          <Button type="button" size="sm" onClick={submit} disabled={invalid || review.pending}>
            {t("reviewSendSuggestions")}
          </Button>
        </div>
      </footer>
    </>
  );
}
