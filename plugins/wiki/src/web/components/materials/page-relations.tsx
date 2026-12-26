/** Link readable project tasks and locate their occurrences on the current page. */
import { createPortal } from "react-dom";
import { MaterialsSection } from "./materials-section.js";
import { useTasks } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useQuery } from "@tanstack/react-query";
import { usePageLinkMutation } from "../../hooks/mutations/use-page-link-mutation.js";
import type { Editor } from "@tiptap/core";
import { Check, Plus, X } from "lucide-react";
import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { pagePath } from "../../../contracts.js";
import type { RelatedTask } from "../../../domain/task-occurrences.js";
import { WikiButton as Button, LoadState } from "../primitives.js";
import { useEntityContext } from "../editor/entities/context.js";
import { readEntity } from "../../../shared/document/entities/schema.js";
import { WikiLocation } from "../../lib/navigation.js";
import { LinkedTaskRow } from "./linked-task-row.js";
import { TaskFinder } from "./task-finder.js";
import { projectTaskPagesPath, readableTaskIds } from "../../fetchers/tasks.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { WikiSelect } from "../panel-controls.js";

type Batch = { items: RelatedTask[]; nextOffset: number | null };

// Reader and editor remounts share a location. An intentional repeat visit creates a new one.
const handledTaskLinks = new WeakSet<{ hash: string }>();

function TaskPicker({
  scope,
  pageId,
  rows,
  onPick,
  onCancel,
  pending,
}: {
  scope: WikiScope;
  pageId: string;
  rows: RelatedTask[];
  onPick: (id: string) => void;
  onCancel: () => void;
  pending: boolean;
}) {
  const t = useWikiT(),
    api = useWorkspaceApi(scope),
    tasks = useTasks(scope.projectId);
  const [choice, choose] = useState<string | null>(null);
  const pinned = new Set(rows.filter((r) => r.manual).map((r) => r.taskId));
  const options = (tasks.data ?? []).filter((task) => task.projectId === scope.projectId && !pinned.has(task.id));
  const ids = options.map((task) => task.id);
  const allowed = useQuery({
    ...wikiFreshness,
    retry: false,
    refetchInterval: 30000,
    enabled: !tasks.isLoading && !tasks.error,
    queryKey: [...wikiKey(scope), "readable-task-ids", pageId, ids],
    queryFn: () => readableTaskIds(api, pagePath(scope.projectId, pageId), ids),
  });
  const visible = new Set(allowed.isSuccess && allowed.isFetchedAfterMount && !tasks.error ? allowed.data : []);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    form.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div className="wiki-panel-inline-form wiki-panel-add-row" ref={form}>
      <WikiSelect
        hideLabel
        label={t("addTask")}
        disabled={pending || !visible.size}
        value={choice}
        onChange={choose}
        placeholder={t("chooseTask")}
        options={options.filter((task) => visible.has(task.id)).map((task) => ({ value: task.id, label: task.title }))}
      />
      <Button
        type="button"
        size="icon-xs"
        aria-label={t("link")}
        disabled={pending || !choice || !visible.has(choice)}
        onClick={() => choice && onPick(choice)}
      >
        <Check />
      </Button>
      <Button type="button" size="icon-xs" disabled={pending} aria-label={t("cancel")} onClick={onCancel}>
        <X />
      </Button>
      {tasks.error || allowed.isError ? <p role="alert">{t("tasksUnavailable")}</p> : null}
    </div>
  );
}

/** Keep manual task changes exclusive, independently of read-only occurrence navigation. */
export function PageRelations({
  scope,
  pageId,
  editor,
  canWrite,
  onLocate,
  onLocateClose,
  finderTarget,
}: {
  scope: WikiScope;
  pageId: string;
  editor: Editor | null;
  canWrite: boolean;
  onLocate?: () => void;
  onLocateClose?: (target: HTMLElement | null) => void;
  finderTarget?: HTMLElement | null;
}) {
  const t = useWikiT(),
    api = useWorkspaceApi(scope),
    context = useEntityContext();
  const heading = useId(),
    add = useRef<HTMLButtonElement>(null),
    restoreFocus = useRef(false),
    returnTo = useRef<HTMLElement | null>(null);
  const [adding, setAdding] = useState(false),
    [selected, select] = useState<string | null>(null);
  const generation = useRef(0);
  const invalidateLookup = useCallback(() => {
    generation.current++;
  }, []);
  const path = pagePath(scope.projectId, pageId);
  const links = useQuery({
    ...wikiFreshness,
    retry: false,
    refetchInterval: 30000,
    gcTime: 0,
    queryKey: [...wikiKey(scope), "page-tasks", pageId],
    queryFn: async () => {
      const rows = new Map<string, RelatedTask>();
      let offset: number | null = 0;
      do {
        const q = new URLSearchParams({
          offset: String(offset),
          expectedWorkspaceId: scope.workspaceId,
        });
        const batch: Batch = await api.get(path + "/related-tasks?" + q);
        for (const row of batch.items) rows.set(row.taskId, row);
        offset = batch.nextOffset;
      } while (offset !== null);
      return [...rows.values()];
    },
  });
  const mutation = usePageLinkMutation(scope, pageId, "tasks", {
    mutationFn: ({ id, pin }: { id: string; pin: boolean }) => {
      const dest = projectTaskPagesPath(scope.projectId, id) + "/" + encodeURIComponent(pageId);
      return pin ? api.put(dest) : api.delete(dest);
    },
    onSuccess: () => {
      if (adding) {
        setAdding(false);
        restoreFocus.current = true;
      }
    },
  });
  useEffect(() => {
    if (!adding && !mutation.isPending && restoreFocus.current) {
      restoreFocus.current = false;
      // MaterialsSection may have focused the heading when the picker disappeared.
      if (document.activeElement === document.body || document.activeElement === document.getElementById(heading))
        add.current?.focus();
    }
  }, [adding, mutation.isPending, heading]);
  const { refetch } = links;
  const check = useCallback(
    async (id: string) => {
      const fresh = await refetch({ cancelRefetch: false });
      return fresh.isSuccess && fresh.data.some((row) => row.taskId === id && row.count > 0);
    },
    [refetch],
  );
  /** Consume a task link only once its access check completes in the current panel. */
  const find = useCallback(
    async (id: string, button: HTMLElement | null, link?: { hash: string }) => {
      select(null);
      const token = ++generation.current;
      const allowed = await check(id);
      if (token !== generation.current) return;
      if (allowed && link) handledTaskLinks.add(link);
      returnTo.current = button;
      if (allowed) onLocate?.();
      select(allowed ? id : null);
    },
    [check, onLocate],
  );
  const close = useCallback(
    (reason?: "empty") => {
      generation.current++;
      select(null);
      if (reason === "empty" && editor && !editor.isDestroyed && editor.view.hasFocus()) return;
      const target = returnTo.current;
      if (onLocateClose) {
        onLocateClose(target);
        return;
      }
      (target?.isConnected ? target : document.getElementById(heading))?.focus();
    },
    [heading, editor, onLocateClose],
  );
  const location = useContext(WikiLocation);
  useEffect(() => {
    const q = new URLSearchParams(location?.hash.slice(1));
    const target = readEntity({ kind: "task", id: q.get("task") });
    const samePage = q.get("project") === scope.projectId && q.get("page") === pageId;
    if (location && samePage && target && !handledTaskLinks.has(location)) void find(target.id, null, location);
    else select(null);
    // Invalidate every outstanding lookup, including requests started after mount.
    return invalidateLookup;
  }, [location, scope.projectId, pageId, find, invalidateLookup]);
  const ready = links.isSuccess && links.isFetchedAfterMount && !!context;
  const rows = ready ? links.data : [];
  const present = selected && rows.some((r) => r.taskId === selected && r.count > 0);
  useEffect(() => {
    if (selected && (links.isError || (ready && !present))) close("empty");
  }, [selected, ready, present, links.isError, close]);
  return (
    <MaterialsSection
      kind="tasks"
      label={t("linkedTasks")}
      count={ready ? rows.length : undefined}
      headingId={heading}
      actions={
        <>
          {canWrite && (
            <Button
              ref={add}
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("addTask")}
              title={t("addTask")}
              aria-expanded={adding}
              disabled={!ready || adding || mutation.isPending}
              onClick={() => {
                if (mutation.resetIfIdle()) setAdding(true);
              }}
            >
              <Plus />
            </Button>
          )}
        </>
      }
    >
      {!ready ? (
        <LoadState error={links.isError} retry={() => void links.refetch()} />
      ) : rows.length ? (
        <ul className="wiki-related-list">
          {rows.map((row) => (
            <LinkedTaskRow
              key={row.taskId}
              row={row}
              context={context}
              canWrite={canWrite}
              pending={mutation.isPending}
              canFind={!!editor}
              onPin={() => mutation.mutate({ id: row.taskId, pin: !row.manual })}
              onFind={(button) => void find(row.taskId, button)}
            />
          ))}
        </ul>
      ) : (
        <p className="wiki-panel-desc">{t("linkedTasksEmpty")}</p>
      )}
      {canWrite && ready && adding && (
        <TaskPicker
          scope={scope}
          pageId={pageId}
          rows={rows}
          pending={mutation.isPending}
          onPick={(id) => mutation.mutate({ id, pin: true })}
          onCancel={() => {
            if (!mutation.resetIfIdle()) return;
            setAdding(false);
            restoreFocus.current = true;
          }}
        />
      )}
      {mutation.isError && (
        <p role="alert" className="wiki-panel-error">
          {t("saveError")}
        </p>
      )}
      {editor &&
        !editor.isDestroyed &&
        present &&
        (finderTarget ? (
          createPortal(
            <TaskFinder
              key={selected}
              editor={editor}
              taskId={selected}
              check={() => check(selected)}
              onClose={close}
            />,
            finderTarget,
          )
        ) : (
          <TaskFinder key={selected} editor={editor} taskId={selected} check={() => check(selected)} onClose={close} />
        ))}
    </MaterialsSection>
  );
}
