import { Dialog } from "@base-ui/react/dialog";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useMemo, useState } from "react";
import { type PageSummary, pagePath } from "../../../contracts.js";
import { branchIds, pageForest } from "../../lib/page-tree.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiKey } from "../../lib/wiki-data.js";
import { WikiSelect } from "../panel-controls.js";

export function PageMove({
  scope,
  page,
  pages,
  onClose,
  returnFocus,
}: {
  scope: WikiScope;
  page: PageSummary;
  pages: PageSummary[];
  onClose: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const t = useWikiT();
  const api = useWorkspaceApi(scope);
  const queryClient = useQueryClient();
  const candidates = useMemo(() => {
    const pending = pageForest(pages).reverse();
    let excluded = new Set([page.id]);
    while (pending.length) {
      const node = pending.pop();
      if (!node) break;
      if (node.page.id === page.id) {
        excluded = branchIds(node);
        break;
      }
      pending.push(...node.children);
    }
    return pages.filter(({ id }) => !excluded.has(id));
  }, [page.id, pages]);
  const [parent, setParent] = useState(page.parentId ?? "");
  const [position, setPosition] = useState(
    pages.filter((item) => item.parentId === page.parentId && item.position < page.position).length,
  );
  const siblings = candidates
    .filter((item) => item.parentId === (parent || null))
    .sort((left, right) => left.position - right.position);
  const move = useMutation({
    mutationFn: () =>
      api.post(`${pagePath(scope.projectId, page.id)}/move`, {
        parentId: parent || null,
        position: Math.min(position, siblings.length),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: wikiKey(scope) });
      onClose();
    },
  });

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !move.isPending) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="wiki-panel-dialog-backdrop" />
        <Dialog.Viewport className="wiki-panel-dialog-viewport">
          <Dialog.Popup className="wiki-panel-dialog-popup" finalFocus={returnFocus}>
            <div className="wiki-panel-dialog-header">
              <Dialog.Title className="wiki-panel-dialog-title">{t("move")}</Dialog.Title>
            </div>
            <form
              className="wiki-panel-dialog-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!move.isPending) move.mutate();
              }}
            >
              <div className="wiki-panel-dialog-body">
                <WikiSelect
                  disabled={move.isPending}
                  label={t("parent")}
                  options={[
                    { value: "", label: t("root") },
                    ...candidates.map(({ id, title }) => ({
                      value: id,
                      label: title,
                    })),
                  ]}
                  onChange={(value) => {
                    const nextParent = value ?? "";
                    setParent(nextParent);
                    setPosition(candidates.filter(({ parentId }) => parentId === (nextParent || null)).length);
                  }}
                  value={parent}
                />
                <WikiSelect
                  disabled={move.isPending}
                  label={t("position")}
                  options={[
                    { value: "0", label: t("first") },
                    ...siblings.map(({ title }, index) => ({
                      value: String(index + 1),
                      label: t("after", { title }),
                    })),
                  ]}
                  onChange={(value) => setPosition(Number(value))}
                  value={String(Math.min(position, siblings.length))}
                />
                {move.isError ? (
                  <p className="wiki-panel-error" role="alert">
                    {t("saveError")}
                  </p>
                ) : null}
              </div>
              <div className="wiki-panel-dialog-footer">
                <Button disabled={move.isPending} onClick={onClose} size="sm" type="button" variant="outline">
                  {t("cancel")}
                </Button>
                <Button disabled={move.isPending} size="sm" type="submit">
                  {move.isPending ? <Spinner /> : null}
                  {t("move")}
                </Button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
