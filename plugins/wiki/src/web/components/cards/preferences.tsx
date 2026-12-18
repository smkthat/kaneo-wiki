import { isPluginApiError, useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import {
  type CardDefault,
  type CardDefaults,
  type CardKind,
  type CardPreferences,
  type CardView,
  type CustomField,
  cardKinds,
  customId,
  defaultCardView,
  isCardPreferences,
  resolveCardView,
} from "../../../card-preferences.js";
import { projectPath } from "../../../contracts.js";
import { authorizedRead, type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { changePreference, type Personal, priorityStyle, readPersonal, storageKey } from "../../lib/cards/personal.js";

const read = (key: string) => localStorage.getItem(key);

// Retain unsaved choices across project navigation when storage is disabled.
const sessionChoices = new Map<string, Personal>();
function preferences(scope: WikiScope) {
  const unsaved = sessionChoices.get(storageKey(scope));
  if (unsaved) return { personal: unsaved, persistent: false };
  try {
    return { personal: readPersonal(read, scope), persistent: true };
  } catch {
    return { personal: {} as Personal, persistent: false };
  }
}

function usePersonal(scope: WikiScope) {
  const [{ personal, persistent }, setLocal] = useState(() => preferences(scope));
  const [style, setStyle] = useState(() => priorityStyle(read));
  const key = storageKey(scope);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if ((event.key === key || event.key === null) && persistent) setLocal(preferences(scope));
      if (event.key === "user-preferences" || event.key === null) setStyle(priorityStyle(read));
    }
    const focus = () => setStyle(priorityStyle(read));
    window.addEventListener("storage", sync);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", focus);
    };
  }, [key, persistent, scope]);
  function update(kind: CardKind, entry: Personal[CardKind]) {
    const next = { ...personal };
    if (entry && Object.keys(entry).length) next[kind] = entry;
    else delete next[kind];
    try {
      if (Object.keys(next).length) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      sessionChoices.delete(key);
      setLocal({ personal: next, persistent: true });
    } catch {
      sessionChoices.set(key, next);
      setLocal({ personal: next, persistent: false });
    }
  }
  return { personal, persistent, update, style };
}

const perKind = <T,>(get: (kind: CardKind) => T): Record<CardKind, T> => ({
  task: get("task"),
  project: get("project"),
  page: get("page"),
  user: get("user"),
});
function projectPreferences(kind: CardKind, custom: CustomField[], view: CardView): CardPreferences {
  const original = defaultCardView(kind, custom);
  const visible = Object.fromEntries(Object.entries(view.visible).filter(([id, on]) => original.visible[id] !== on));
  const preferences: CardPreferences = {};
  if (Object.keys(visible).length) preferences.visible = visible;
  if (view.lines !== original.lines) preferences.lines = view.lines;
  if (view.order.some((id, i) => original.order[i] !== id)) preferences.order = view.order;
  return preferences;
}
const emptyViews = perKind((kind) => defaultCardView(kind, []));
const noCustom: CustomField[] = [];

function usePreferences(scope: WikiScope, allowed: boolean, settings: boolean) {
  const wiki = useWorkspaceApi(scope);
  const kaneo = useKaneoApi();
  const client = useQueryClient();
  const { personal, persistent, update, style } = usePersonal(scope);
  const [requested, request] = useState(false);
  const url = `${projectPath(scope.projectId)}/card-defaults`;
  const key = [...wikiKey(scope), "card-defaults"];
  const shared = useQuery({
    ...wikiFreshness,
    enabled: allowed,
    queryKey: key,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const all = await authorizedRead(wiki.get<CardDefaults>(url));
      if (!all) return null;
      for (const kind of cardKinds) {
        const row = all[kind];
        if (row && (!Number.isSafeInteger(row.version) || row.version < 1 || !isCardPreferences(kind, row.preferences)))
          throw new Error("Invalid card defaults");
      }
      return all;
    },
  });
  const { refetch: refreshDefaults } = shared;
  useEffect(() => {
    if (!allowed) return;
    // Visibility alone does not change between two side-by-side windows.
    const refresh = () => void refreshDefaults({ cancelRefetch: false });
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [allowed, refreshDefaults]);
  const rows = allowed && shared.isSuccess && shared.isFetchedAfterMount ? shared.data : undefined;
  const needsCustom =
    settings ||
    requested ||
    Object.entries({
      ...rows?.task?.preferences.visible,
      ...personal.task?.visible,
    }).some(([key, on]) => on && key.startsWith("custom:"));
  const fields = useQuery({
    ...wikiFreshness,
    enabled: allowed && needsCustom,
    queryKey: [...wikiKey(scope), "card-fields"],
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const items = await authorizedRead(
        kaneo.get<(CustomField & { projectId: string })[]>(
          `/custom-field/project/${encodeURIComponent(scope.projectId)}`,
        ),
      );
      if (!items) return null;
      return items
        .filter((f) => f.projectId === scope.projectId && customId.test(f.id))
        .map(({ id, name, type }) => ({ id, name, type }));
    },
  });
  const custom = allowed && fields.isSuccess && fields.data && fields.isFetchedAfterMount ? fields.data : noCustom;
  const defaults = useMemo(
    () => perKind((kind) => resolveCardView(kind, custom, rows?.[kind]?.preferences)),
    [custom, rows],
  );
  const views = useMemo(
    () => perKind((kind) => resolveCardView(kind, custom, personal[kind], defaults[kind])),
    [custom, personal, defaults],
  );
  const versions = perKind((kind) => rows?.[kind]?.version ?? 0);
  async function save(kind: CardKind, view: CardView, version: number) {
    if (!rows || (kind === "task" && (!fields.isSuccess || !fields.data))) throw new Error("Card settings unavailable");
    try {
      const row = await wiki.put<CardDefault>(`${url}/${kind}`, {
        version,
        preferences: projectPreferences(kind, custom, view),
      });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<CardDefaults>(key, (old) => ({
        ...old,
        [kind]: row,
      }));
      void shared.refetch();
    } catch (error) {
      if (isPluginApiError(error) && error.status === 409) throw new Error("conflict");
      if (isPluginApiError(error) && [401, 403, 404].includes(error.status))
        void client.invalidateQueries({
          queryKey: [...wikiKey(scope), "access"],
        });
      throw error;
    }
  }
  return {
    custom,
    defaults,
    views,
    versions,
    save,
    articleVisible: allowed && !settings,
    priorityStyle: style,
    persistent,
    request,
    loading: shared.isPending || (needsCustom && fields.isPending),
    error: shared.isError || shared.data === null,
    customError: fields.isError || fields.data === null,
    reload: async () => {
      const [defaults, definitions] = await Promise.all([
        shared.refetch({ throwOnError: true }),
        needsCustom ? fields.refetch({ throwOnError: true }) : undefined,
      ]);
      if (defaults.data === null || definitions?.data === null) throw new Error("Card settings unavailable");
    },
    overridden(kind: CardKind, field: string) {
      const value = personal[kind];
      return field === "order" || field === "lines"
        ? value?.[field] !== undefined
        : value?.visible?.[field] !== undefined;
    },
    change(kind: CardKind, field: string, value: boolean | number | string[] | undefined) {
      update(kind, changePreference(personal[kind] ?? {}, defaults[kind], field, value));
    },
    reset: (kind: CardKind) => update(kind, undefined),
  };
}

const fallback: ReturnType<typeof usePreferences> = {
  views: emptyViews,
  defaults: emptyViews,
  versions: perKind(() => 0),
  custom: noCustom,
  articleVisible: true,
  priorityStyle: "marks",
  loading: false,
  error: false,
  customError: false,
  persistent: false,
  request: () => {},
  overridden: () => false,
  change: () => {},
  reset: () => {},
  reload: async () => {},
  save: async () => {
    throw new Error("No Wiki project");
  },
};
const Preferences = createContext(fallback);

export function CardProvider({
  scope,
  allowed,
  settings,
  children,
}: {
  scope: WikiScope;
  allowed: boolean;
  settings: boolean;
  children: ReactNode;
}) {
  const value = usePreferences(scope, allowed, settings);
  return <Preferences.Provider value={value}>{children}</Preferences.Provider>;
}
export function useCardPreferences(inspect = false) {
  const value = useContext(Preferences);
  const { request } = value;
  useEffect(() => {
    if (inspect) request(true);
  }, [inspect, request]);
  return value;
}
