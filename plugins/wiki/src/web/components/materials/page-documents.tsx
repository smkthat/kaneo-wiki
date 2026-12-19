import { Input, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { type DocumentLink, pagePath } from "../../../contracts.js";
import { MAX_DOCUMENT_LINKS, readDocumentLink } from "../../../domain/document-url.js";
import { WikiButton as Button, LoadState } from "../primitives.js";
import { cardDate } from "../editor/entities/card-text.js";
import { MaterialsSection } from "./materials-section.js";
import { RelatedListRow } from "./related-list-row.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey, workspacePath } from "../../lib/wiki-data.js";

export function PageDocuments({ scope, pageId, canWrite }: { scope: WikiScope; pageId: string; canWrite: boolean }) {
  const t = useWikiT(),
    api = useWorkspaceApi(scope),
    client = useQueryClient();
  const headingId = useId();
  const restoreFocus = useRef(false);
  const path = `${pagePath(scope.projectId, pageId)}/documents`;
  const queryKey = [...wikiKey(scope), "documents", pageId];
  const links = useQuery({
    ...wikiFreshness,
    queryKey,
    queryFn: () => api.get<DocumentLink[]>(workspacePath(path, scope.workspaceId)),
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  });
  const ready = links.isSuccess && links.isFetchedAfterMount;
  const [adding, setAdding] = useState(false),
    [title, setTitle] = useState(""),
    [url, setUrl] = useState(""),
    [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLFormElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (adding) input.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [adding]);
  function reset() {
    setAdding(false);
    setTitle("");
    setUrl("");
    setInvalid(false);
    restoreFocus.current = true;
  }
  const mutation = useMutation({
    mutationFn: async (value: { kind: "add"; title: string; url: string } | { kind: "remove"; id: string }) =>
      value.kind === "add"
        ? api.post(path, { title: value.title, url: value.url })
        : api.delete(`${path}/${encodeURIComponent(value.id)}`),
    onSuccess: async (_, value) => {
      if (value.kind === "add") reset();
      await client.invalidateQueries({ queryKey: wikiKey(scope) });
    },
  });
  useEffect(() => {
    if (!adding && !mutation.isPending && restoreFocus.current) {
      restoreFocus.current = false;
      (trigger.current?.disabled ? document.getElementById(headingId) : trigger.current)?.focus();
    }
  }, [adding, mutation.isPending, headingId]);

  return (
    <MaterialsSection
      kind="documents"
      label={t("linkedDocuments")}
      count={ready ? links.data.length : undefined}
      headingId={headingId}
      className="wiki-work-panel wiki-document-links"
      actions={
        <>
          {canWrite ? (
            <Button
              ref={trigger}
              size="icon-xs"
              variant="ghost"
              aria-label={t("addDocument")}
              title={t("addDocument")}
              aria-expanded={adding}
              disabled={adding || !ready || links.data.length >= MAX_DOCUMENT_LINKS}
              onClick={() => {
                mutation.reset();
                setAdding(true);
              }}
            >
              <Plus aria-hidden="true" size={14} />
            </Button>
          ) : null}
        </>
      }
    >
      {!ready ? (
        <LoadState error={links.isError} retry={() => void links.refetch()} />
      ) : links.data.length ? (
        <ul className="wiki-panel-list wiki-related-list">
          {links.data.map((link) => {
            const external = new URL(link.url, window.location.origin).origin !== window.location.origin;
            const updated = link.target?.updatedAt;
            const date = updated && cardDate(updated, t("locale"));
            return (
              <RelatedListRow
                key={link.id}
                kind="document"
                title={
                  <a
                    className="wiki-related-title wiki-document-link"
                    href={link.url}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                    title={link.title}
                  >
                    {link.title}
                  </a>
                }
                date={
                  date ? (
                    <time
                      dateTime={updated}
                      title={t("documentPageUpdated", {
                        date: cardDate(updated ?? "", t("locale"), true) ?? date,
                      })}
                    >
                      <span className="wiki-visually-hidden">
                        {t("documentPageUpdated", {
                          date: cardDate(updated ?? "", t("locale"), true) ?? date,
                        })}
                      </span>
                      <span aria-hidden="true">{date}</span>
                    </time>
                  ) : undefined
                }
                actions={
                  canWrite ? (
                    <Button
                      aria-label={t("unlinkDocument", { title: link.title })}
                      title={t("unlink")}
                      size="icon-xs"
                      variant="ghost"
                      disabled={mutation.isPending}
                      onClick={() => mutation.mutate({ kind: "remove", id: link.id })}
                    >
                      {mutation.isPending &&
                      mutation.variables.kind === "remove" &&
                      mutation.variables.id === link.id ? (
                        <Spinner />
                      ) : (
                        <X aria-hidden="true" size={14} />
                      )}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </ul>
      ) : (
        <p className="wiki-panel-desc">{t("linkedDocumentsEmpty")}</p>
      )}
      {adding && canWrite ? (
        <form
          className="wiki-panel-add-row wiki-document-link-form"
          ref={input}
          onSubmit={(event) => {
            event.preventDefault();
            if (mutation.isPending) return;
            const parsed = readDocumentLink({ title, url });
            setInvalid(!parsed);
            if (parsed) mutation.mutate({ kind: "add", ...parsed });
          }}
        >
          <div className="wiki-document-link-field wiki-document-link-title">
            <Input
              aria-label={t("documentName")}
              placeholder={t("documentName")}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={300}
              disabled={mutation.isPending}
              required
            />
          </div>
          <div className="wiki-document-link-field">
            <Input
              aria-label={t("documentUrl")}
              placeholder={t("documentUrl")}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              maxLength={2048}
              disabled={mutation.isPending}
              required
            />
          </div>
          <div className="wiki-document-link-actions">
            <Button
              type="submit"
              size="icon-xs"
              variant="ghost"
              aria-label={t("link")}
              title={t("link")}
              disabled={!title.trim() || !url.trim() || mutation.isPending}
            >
              {mutation.isPending ? <Spinner /> : <Check aria-hidden="true" size={14} />}
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("cancel")}
              title={t("cancel")}
              disabled={mutation.isPending}
              onClick={() => {
                mutation.reset();
                reset();
              }}
            >
              <X aria-hidden="true" size={14} />
            </Button>
          </div>
        </form>
      ) : null}
      {invalid || mutation.isError ? (
        <p className="wiki-panel-error" role="alert">
          {t(
            invalid
              ? "documentLinkInvalid"
              : isPluginApiError(mutation.error) && mutation.error.status === 409
                ? "documentLinkConflict"
                : "saveError",
          )}
        </p>
      ) : null}
    </MaterialsSection>
  );
}
