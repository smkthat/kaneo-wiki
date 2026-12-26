/** Filter the page tree by search text and project labels. */
import { useLabels } from "../../hooks/queries/use-labels.js";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WikiScope } from "../../lib/wiki-data.js";
import { tagKey } from "../../../domain/tags.js";
import { dismissLabelPicker, LabelChip } from "./labels.js";

/** Keep focus in the search field on selection and let Tab leave the suggestions naturally. */
export function LabelSearch({
  scope,
  query,
  onQuery,
  ids,
  onIds,
  mode,
  onMode,
}: {
  scope: WikiScope;
  query: string;
  onQuery: (q: string) => void;
  ids: string[];
  onIds: (ids: string[]) => void;
  mode: "any" | "all";
  onMode: (m: "any" | "all") => void;
}) {
  const t = useWikiT();
  const [open, show] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const labels = useLabels(scope, open || ids.length > 0);
  const { data, isFetchedAfterMount, isSuccess, fetchStatus } = labels;
  useEffect(() => {
    if (!ids.length || !isFetchedAfterMount || !isSuccess || fetchStatus !== "idle" || !data) return;
    const available = new Set(data.map((tag) => tag.id));
    const retained = ids.filter((id) => available.has(id));
    if (retained.length !== ids.length) onIds(retained);
  }, [ids, onIds, data, isFetchedAfterMount, isSuccess, fetchStatus]);
  const choices = data ?? [];
  // UUIDs and comma separators share the 4096-character tags parameter.
  const limit = Math.floor((4096 + 1) / 37);
  /** Leave a stable Tab target when a filter button disappears. */
  function removeFilters(remaining: string[]) {
    search.current?.focus({ preventScroll: true });
    show(false);
    onIds(remaining);
  }
  /** Return focus before the selected suggestion is removed from the list. */
  function choose(id: string) {
    if (ids.length >= limit) return;
    search.current?.focus({ preventScroll: true });
    onIds([...ids, id]);
    if (choices.some((tag) => tag.id === id && tagKey(tag.name) === tagKey(query))) onQuery("");
  }
  return (
    <fieldset
      className="wiki-label-search"
      aria-label={t("search")}
      onKeyDown={(e) => dismissLabelPicker(e, open, () => show(false))}
      onBlur={(e) => {
        // Hiding options with :focus-within during Tab sends focus back to the start of the drawer.
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <div className="wiki-label-field">
        <Search size={14} aria-hidden="true" />
        {choices
          .filter((tag) => ids.includes(tag.id))
          .map((tag) => (
            <button
              type="button"
              key={tag.id}
              aria-label={t("labelDetach", { name: tag.name })}
              onClick={() => removeFilters(ids.filter((id) => id !== tag.id))}
            >
              <LabelChip {...tag} /> ×
            </button>
          ))}
        <input
          ref={search}
          name="wiki-search"
          type="search"
          autoComplete="off"
          maxLength={512}
          aria-label={t("search")}
          placeholder={t("search")}
          value={query}
          onFocus={() => show(true)}
          onClick={() => show(true)}
          onChange={(event) => {
            show(true);
            onQuery(event.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              const tag = choices.find((tag) => !ids.includes(tag.id) && tagKey(tag.name) === tagKey(query));
              if (tag) {
                e.preventDefault();
                choose(tag.id);
              }
            }
          }}
        />
      </div>
      {ids.length >= limit && <p role="status">{t("labelFilterLimit", { count: limit })}</p>}
      {open && (
        <div className="wiki-label-options">
          {choices
            .filter((tag) => !ids.includes(tag.id))
            .map((tag) => (
              <button type="button" key={tag.id} disabled={ids.length >= limit} onClick={() => choose(tag.id)}>
                <LabelChip {...tag} />
              </button>
            ))}
        </div>
      )}
      {(ids.length > 0 || query) && (
        <div className="wiki-label-actions">
          {ids.length > 1 && (
            <fieldset className="wiki-label-modes" aria-label={t("labels")}>
              {(["any", "all"] as const).map((value) => (
                <button type="button" key={value} aria-pressed={mode === value} onClick={() => onMode(value)}>
                  {t(value === "any" ? "labelAny" : "labelAll")}
                </button>
              ))}
            </fieldset>
          )}
          <button
            className="wiki-label-reset"
            type="button"
            onClick={() => {
              removeFilters([]);
              onMode("any");
              onQuery("");
            }}
          >
            {t("labelReset")}
          </button>
        </div>
      )}
    </fieldset>
  );
}
