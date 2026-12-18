import { Popover } from "@base-ui/react/popover";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Tag } from "lucide-react";
import { type KeyboardEvent, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { projectPath } from "../../contracts.js";
import type { LabelValue } from "../../domain/input.js";
import { patchTags, readTags, tagKey } from "../../domain/tags.js";
import { projectRead, useWorkspaceApi, type WikiScope, wikiKey, workspacePath } from "../wiki-data.js";
import "./labels.css";

export type LabelRow = LabelValue & {
  id: string;
  count: number;
  version: number;
};
export function useLabels(scope: WikiScope, enabled = true) {
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  return useQuery({
    queryKey: [...wikiKey(scope), "labels"],
    enabled,
    queryFn: () =>
      projectRead(
        api.get<LabelRow[]>(workspacePath(projectPath(scope.projectId) + "/tags", scope.workspaceId)),
        client,
        scope,
      ),
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
}
export function useLabelAccess(scope: WikiScope, enabled = true) {
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  return useQuery({
    queryKey: [...wikiKey(scope), "labelAccess"],
    enabled,
    queryFn: () =>
      projectRead(
        api.get<{ create: boolean; update: boolean; remove: boolean }>(
          workspacePath(projectPath(scope.projectId) + "/tags/access", scope.workspaceId),
        ),
        client,
        scope,
      ),
    refetchOnMount: "always",
  });
}
export { LabelChip } from "./label-chip.js";

import { LabelChip, labelColor } from "./label-chip.js";

const palette = [
  "#78716c",
  "#64748b",
  "#8b5cf6",
  "#059669",
  "#16a34a",
  "#d97706",
  "#ea580c",
  "#e11d48",
  "#dc2626",
  "#2563eb",
  "#0ea5e9",
  "#0891b2",
  "#c026d3",
];
export function LabelColor({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const t = useT();
  return (
    <fieldset className="wiki-label-colors">
      <legend>{t("labelColor")}</legend>
      {palette.map((color, i) => (
        <button
          type="button"
          key={color}
          aria-pressed={color.toLowerCase() === value.toLowerCase()}
          aria-label={t("labelTone" + i)}
          title={t("labelTone" + i)}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
        />
      ))}
      <input
        type="color"
        aria-label={t("labelCustom")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </fieldset>
  );
}
export function LabelDialog({
  title,
  close,
  restoreFocus,
  children,
}: {
  title: string;
  close: () => void;
  restoreFocus?: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = dialog?.ownerDocument.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (restoreFocus) restoreFocus();
      else if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [restoreFocus]);
  return (
    <dialog
      className="wiki-label-dialog"
      ref={ref}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <h2>{title}</h2>
      {children}
      <Button type="button" variant="ghost" onClick={close}>
        {t("close")}
      </Button>
    </dialog>
  );
}
export function dismissLabelPicker(event: KeyboardEvent<HTMLFieldSetElement>, open: boolean, close: () => void) {
  if (event.key !== "Escape" || !open || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.querySelector("input")?.focus({ preventScroll: true });
  close();
}

function pageTagNames(source: string) {
  try {
    return readTags(source);
  } catch {
    return null;
  }
}

export function selectedLabels(source: string, pending: LabelValue[]) {
  const names = pageTagNames(source);
  if (!names) return pending;
  const keys = new Set(names.map(tagKey));
  return pending.filter((label) => keys.has(tagKey(label.name)));
}

export function PageLabels({
  scope,
  source,
  onChange,
  pending = [],
}: {
  scope: WikiScope;
  source: string;
  pending?: LabelValue[];
  onChange?: (source: string, selection: LabelValue[]) => void;
}) {
  const t = useT();
  const names = pageTagNames(source);
  const directory = useLabels(scope, !!onChange || !!names?.length);
  const rights = useLabelAccess(scope, !!onChange);
  if (!rights.data?.update) onChange = undefined;
  const [query, search] = useState(""),
    [focus, setFocus] = useState(false),
    [color, setColor] = useState<string | null>(null),
    [error, fail] = useState(false),
    [active, setActive] = useState(0);
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const restoreInput = useCallback(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (focus) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, focus, listId]);
  if (color !== null && (!onChange || !rights.data?.create || !names)) setColor(null);
  if (!names) return onChange ? <p role="status">{t("labelRepair")}</p> : null;
  const choices = [
    ...(directory.data ?? []),
    ...pending.filter((p) => !p.id && !directory.data?.some((tag) => tagKey(tag.name) === tagKey(p.name))),
  ];
  for (const name of names) {
    if (!choices.some((tag) => tagKey(tag.name) === tagKey(name))) choices.push({ name, color: palette[0] });
  }
  const existing = choices.find((tag) => tagKey(tag.name) === tagKey(query));
  function apply(next: string[], change: LabelValue | string) {
    if (trigger.current?.matches(":disabled")) return;
    try {
      const key = tagKey(typeof change === "string" ? change : change.name);
      const selection = pending.filter((p) => tagKey(p.name) !== key);
      if (typeof change !== "string") selection.push(change);
      onChange?.(patchTags(source, next), selection);
      search("");
      setActive(0);
      fail(false);
      input.current?.focus();
    } catch {
      fail(true);
    }
  }
  const select = ({ name, color, id }: LabelValue) => {
    if (names.some((n) => tagKey(n) === tagKey(name)))
      apply(
        names.filter((n) => tagKey(n) !== tagKey(name)),
        name,
      );
    else apply([...names, name], { name, color, id });
  };
  const chips = names.map((name) => {
    const chip = (
      <LabelChip key={name} name={name} color={choices.find((tag) => tagKey(tag.name) === tagKey(name))?.color} />
    );
    return <span key={name}>{chip}</span>;
  });
  if (!onChange) return <div className="wiki-labels">{chips}</div>;
  const filtered = choices.filter((tag) => tagKey(tag.name).includes(tagKey(query)));
  const canCreate = !existing && rights.data?.create && !!query.trim();
  const optionCount = filtered.length + (canCreate ? 1 : 0);
  function choose(index: number) {
    if (filtered[index]) select(filtered[index]);
    else if (canCreate && index === filtered.length) setColor(palette[0]);
  }
  return (
    <fieldset className="wiki-label-editor" aria-label={t("labels")}>
      <Popover.Root
        open={focus}
        onOpenChange={(open) => {
          if (color === null) setFocus(open);
        }}
      >
        <Popover.Trigger ref={trigger} className="wiki-label-trigger" aria-label={t("pageLabelsEdit")}>
          <Tag aria-hidden="true" size={14} />
          {chips.length ? chips : <span>{t("pageLabelsAdd")}</span>}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner align="start" sideOffset={5} collisionPadding={8} className="wiki-label-positioner">
            <Popover.Popup
              className="wiki-label-picker"
              initialFocus={input}
              finalFocus={trigger}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (!query && /^[1-9]$/.test(e.key) && Number(e.key) <= optionCount) {
                  e.preventDefault();
                  e.stopPropagation();
                  choose(Number(e.key) - 1);
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((index) =>
                    optionCount ? (index + (e.key === "ArrowDown" ? 1 : -1) + optionCount) % optionCount : 0,
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  choose(Math.min(active, optionCount - 1));
                }

                if (e.key === "Escape" && !e.nativeEvent.isComposing && color === null) {
                  e.preventDefault();
                  e.stopPropagation();
                  setFocus(false);
                  trigger.current?.focus();
                }
              }}
            >
              <Popover.Title className="wiki-visually-hidden">{t("labels")}</Popover.Title>
              <input
                ref={input}
                className="wiki-label-picker-search"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listId}
                aria-activedescendant={optionCount ? `${listId}-${Math.min(active, optionCount - 1)}` : undefined}
                aria-label={t("labels")}
                placeholder={t("labelSearchPlaceholder")}
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  setActive(0);
                }}
              />
              <div
                className="wiki-label-picker-options"
                id={listId}
                role="listbox"
                aria-label={t("labels")}
                aria-multiselectable="true"
              >
                {filtered.map((tag, index) => {
                  const selected = names.some((n) => tagKey(n) === tagKey(tag.name));
                  return (
                    <button
                      type="button"
                      role="option"
                      aria-label={tag.name}
                      key={tag.id ?? tag.name}
                      id={`${listId}-${index}`}
                      aria-selected={selected}
                      data-highlighted={active === index || undefined}
                      onMouseEnter={() => setActive(index)}
                      onFocus={() => setActive(index)}
                      onClick={() => select(tag)}
                    >
                      <i
                        aria-hidden="true"
                        style={{
                          backgroundColor: labelColor(tag.color ?? "gray"),
                        }}
                      />
                      <span>{tag.name}</span>
                      {selected ? (
                        <Check aria-hidden="true" size={14} />
                      ) : !query && index < 9 ? (
                        <span className="wiki-label-shortcut" aria-hidden="true">
                          {index + 1}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {canCreate && (
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    id={`${listId}-${filtered.length}`}
                    onFocus={() => setActive(filtered.length)}
                    data-highlighted={active === filtered.length || undefined}
                    onClick={() => setColor(palette[0])}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>{t("labelCreate", { name: query.trim() })}</span>
                  </button>
                )}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {color !== null && rights.data?.create && (
        <LabelDialog
          title={t("labelCreate", { name: query.trim() })}
          close={() => setColor(null)}
          restoreFocus={restoreInput}
        >
          <LabelColor value={color} onChange={setColor} />
          <Button
            type="button"
            onClick={() => {
              apply([...names, query.trim()], { name: query.trim(), color });
              setColor(null);
            }}
          >
            {t("save")}
          </Button>
        </LabelDialog>
      )}
      {error && <p role="alert">{t("labelRepair")}</p>}
    </fieldset>
  );
}
