import { useLabels, useLabelAccess, type LabelRow } from "../../hooks/queries/use-labels.js";
import { Button, Input } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { projectPath } from "../../../contracts.js";
import { fetchProjectPages } from "../../fetchers/pages.js";
import { labelAccessDenied, workspacePath, projectRead, wikiKey, type WikiScope } from "../../lib/wiki-data.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { wikiHref } from "../../lib/navigation.js";
import { LabelChip, LabelColor, LabelDialog } from "./labels.js";

type Impact = {
  tag: Omit<LabelRow, "count">;
  count: number;
  confirmation: string;
};

export function LabelDirectory({ scope, openPage }: { scope: WikiScope; openPage: (id: string) => void }) {
  const t = useWikiT(),
    api = useWorkspaceApi(scope),
    client = useQueryClient();
  const labels = useLabels(scope);
  const path = projectPath(scope.projectId) + "/tags";
  const rights = useLabelAccess(scope);
  const [form, setForm] = useState<"new" | "edit" | "remove" | "pages" | null>(null),
    [tag, setTag] = useState<LabelRow | null>(null);
  const [name, setName] = useState(""),
    [color, setColor] = useState("#78716c"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [impact, setImpact] = useState<Impact | null>(null);
  const request = useRef(0);
  const formAllowed =
    form === "new"
      ? rights.data?.create
      : form === "edit"
        ? rights.data?.update
        : form === "remove"
          ? rights.data?.remove
          : true;
  useEffect(() => {
    if (!formAllowed) {
      request.current++;
      setForm(null);
    }
  }, [formAllowed]);
  async function readImpact(row: LabelRow) {
    const token = ++request.current;
    setImpact(null);
    try {
      const result = await api.get<Impact>(workspacePath(`${path}/${row.id}/impact`, scope.workspaceId));
      if (token !== request.current) return;
      setName(result.tag.name);
      setColor(result.tag.color);
      setImpact(result);
    } catch (reason) {
      if (token !== request.current) return;
      if (isPluginApiError(reason) && reason.status === 403) labelAccessDenied(client, scope);
      setError(reason instanceof Error ? reason.message : "wiki_label_read_failed");
    }
  }
  const pages = useQuery({
    queryKey: [...wikiKey(scope), "labelPages", tag?.id, form],
    refetchInterval: 30_000,
    staleTime: 0,
    retry: false,
    enabled: form === "pages" && !!tag,
    queryFn: () =>
      projectRead(
        fetchProjectPages((p) => api.get(p), scope, "", {
          tags: tag?.id ?? "",
        }),
        client,
        scope,
      ),
  });
  function open(mode: typeof form, row: LabelRow | null) {
    request.current++;
    setImpact(null);
    setTag(row);
    setName(row?.name ?? "");
    setColor(row?.color ?? "#78716c");
    setError("");
    setForm(mode);
    if (row && (mode === "edit" || mode === "remove")) void readImpact(row);
  }
  async function save() {
    if (busy || ((form === "edit" || form === "remove") && !impact)) return;
    setBusy(true);
    setError("");
    try {
      if (form === "new") await api.post(path, { name, color });
      else if (form === "edit")
        await api.put(path + "/" + tag?.id, {
          name,
          color,
          confirmation: impact?.confirmation,
        });
      else if (form === "remove")
        await api.post(path + "/" + tag?.id + "/remove", {
          confirmation: impact?.confirmation,
        });
      else await api.post(path + "/reconcile", {});
      setForm(null);
      await client.invalidateQueries({ queryKey: wikiKey(scope) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "wiki_label_write_failed");
      if (isPluginApiError(reason) && reason.status === 403) labelAccessDenied(client, scope);
      if (tag && isPluginApiError(reason) && reason.status === 409) await readImpact(tag);
    } finally {
      setBusy(false);
    }
  }
  const repairId = /wiki_tags_source_required:([^\s]+)/.exec(error)?.[1];
  const diagnostic = repairId
    ? t("labelRepairPage", { id: repairId })
    : error.includes("wiki_tag_bulk_timeout")
      ? t("labelTimeout")
      : t("labelRetry");
  return (
    <section className="wiki-label-directory">
      <h2>{t("labels")}</h2>
      {labels.isError && <p role="alert">{t("loadError")}</p>}
      {rights.data?.create && (
        <Button type="button" onClick={() => open("new", null)}>
          {t("labelAdd")}
        </Button>
      )}
      {rights.data?.create && rights.data.update && (
        <Button variant="ghost" type="button" disabled={busy} onClick={() => void save()}>
          {t("labelReconcile")}
        </Button>
      )}
      {labels.data?.map((row) => (
        <div key={row.id} className="wiki-label-directory-row">
          <LabelChip {...row} />
          <button
            type="button"
            aria-label={t("labelPages", { name: row.name }) + " (" + row.count + ")"}
            onClick={() => open("pages", row)}
          >
            <FileText size={13} aria-hidden="true" />
            {row.count}
          </button>
          {rights.data?.update && (
            <button type="button" aria-label={t("labelEdit", { name: row.name })} onClick={() => open("edit", row)}>
              <Pencil size={14} />
            </button>
          )}
          {rights.data?.remove && (
            <button type="button" aria-label={t("labelDelete", { name: row.name })} onClick={() => open("remove", row)}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
      {form && formAllowed && (
        <LabelDialog
          title={form === "pages" ? t("labelPages", { name: tag?.name ?? "" }) : t("labels")}
          close={() => {
            if (!busy) open(null, null);
          }}
        >
          {form === "pages" ? (
            pages.isPending ? (
              <p>{t("loading")}</p>
            ) : pages.isError || !pages.data ? (
              <p role="alert">
                {t(pages.error?.message === "wiki_label_list_changed" ? "labelListChanged" : "loadError")}{" "}
                <Button type="button" onClick={() => void pages.refetch()}>
                  {t("retry")}
                </Button>
              </p>
            ) : pages.data.length ? (
              pages.data.map((page) => (
                <p key={page.id}>
                  <a
                    href={wikiHref(scope.workspaceId, scope.projectId, page.id)}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                        e.preventDefault();
                        openPage(page.id);
                      }
                    }}
                  >
                    {page.title}
                  </a>
                </p>
              ))
            ) : (
              <p>{t("searchEmpty")}</p>
            )
          ) : form !== "new" && !impact ? (
            error && tag ? (
              <Button
                type="button"
                onClick={() => {
                  setError("");
                  void readImpact(tag);
                }}
              >
                {t("retry")}
              </Button>
            ) : (
              <p>{t("loading")}</p>
            )
          ) : (
            <>
              {impact && (
                <p>
                  <LabelChip {...impact.tag} /> {form === "edit" && t("labelImpactCount", { count: impact.count })}
                </p>
              )}
              {form === "remove" && impact ? (
                <p>
                  {t("labelRemove", {
                    name: impact.tag.name,
                    count: impact.count,
                  })}
                </p>
              ) : (
                <>
                  <Input aria-label={t("labels")} value={name} onChange={(e) => setName(e.target.value)} />
                  <LabelColor value={color} onChange={setColor} />
                </>
              )}
              <Button type="button" disabled={busy || !name.trim()} onClick={() => void save()}>
                {form === "remove" ? t("labelDelete", { name }) : t("save")}
              </Button>
            </>
          )}
          {error && <p role="alert">{diagnostic}</p>}
        </LabelDialog>
      )}
      {!form && error && <p role="alert">{diagnostic}</p>}
    </section>
  );
}
