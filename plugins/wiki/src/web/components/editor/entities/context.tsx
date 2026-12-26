/** Scope entity records, search and navigation to the current Wiki viewer. */
import { useCurrentUser, useKaneoApi, useOpenTask, usePluginApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import { useQueries, useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext } from "react";
import { authorizedRead, type WikiScope, wikiFreshness, wikiKey } from "../../../lib/wiki-data.js";
import {
  type EntityRecord,
  fetchEntityDirectory,
  isDirectoryKind,
  resolveEntity,
  searchDirectory,
  searchEntities,
} from "./data.js";
import type { EntityKind, EntityReference } from "../../../../shared/document/entities/schema.js";

export type EntityContext = {
  scope: WikiScope;
  apis: {
    wiki: ReturnType<typeof usePluginApi>;
    kaneo: ReturnType<typeof useKaneoApi>;
  };
  openTask: ReturnType<typeof useOpenTask>;
};

const WikiEntityContext = createContext<EntityContext | null>(null);
export const queryOptions = {
  ...wikiFreshness,
  gcTime: 0,
  refetchInterval: 30_000,
  retry: false,
} as const;

type ProviderProps = {
  scope?: WikiScope;
  confirmNavigate?: (action: () => void) => boolean;
  children: ReactNode;
};

export function WikiEntityProvider({ scope, confirmNavigate, children }: ProviderProps) {
  return scope ? (
    <ScopedEntityProvider scope={scope} confirmNavigate={confirmNavigate}>
      {children}
    </ScopedEntityProvider>
  ) : (
    children
  );
}

function ScopedEntityProvider({ scope, confirmNavigate, children }: ProviderProps & { scope: WikiScope }) {
  const user = useCurrentUser();
  const wiki = usePluginApi();
  const kaneo = useKaneoApi();
  const openTask = useOpenTask();
  const context =
    user?.id === scope.userId
      ? {
          scope,
          apis: { wiki, kaneo },
          openTask: (id: string) => {
            if (confirmNavigate) confirmNavigate(() => openTask(id));
            else openTask(id);
          },
        }
      : null;
  return <WikiEntityContext.Provider value={context}>{children}</WikiEntityContext.Provider>;
}

export function useEntityContext() {
  return useContext(WikiEntityContext);
}

function directoryQuery(
  context: EntityContext,
  kind: Extract<EntityKind, "project" | "user">,
  t: ReturnType<typeof useWikiT>,
) {
  return {
    ...queryOptions,
    queryKey: [...wikiKey(context.scope), "entity-directory", kind],
    queryFn: () => authorizedRead(fetchEntityDirectory(context.apis, context.scope, kind)),
    select: (items: EntityRecord[] | null) => {
      // A denied directory stays unavailable in the picker, not an empty match.
      if (!items) throw new Error("Entity directory unavailable");
      return kind === "user"
        ? items.map((item) => (item.title ? item : { ...item, title: t("entityUnnamedMember") }))
        : items;
    },
  };
}

export function useEntityRecord(context: EntityContext, reference: EntityReference, enabled = true) {
  const t = useWikiT();
  const { apis, scope } = context;
  const options = isDirectoryKind(reference.kind)
    ? directoryQuery(context, reference.kind, t)
    : {
        ...queryOptions,
        queryKey: [...wikiKey(scope), "entity-reference", reference.kind, reference.id],
        queryFn: async () => (await authorizedRead(resolveEntity(apis, scope, reference))) ?? [],
      };
  const query = useQuery({
    ...options,
    queryKey: enabled ? options.queryKey : [...wikiKey(scope), "inactive-reference"],
    enabled,
  });
  return {
    item:
      enabled && query.isSuccess && query.isFetchedAfterMount
        ? (query.data.find(({ id }) => id === reference.id) ?? null)
        : null,
    loading: !query.isError && (!query.isFetchedAfterMount || query.isPending),
    ...(query.isError &&
      query.isFetchedAfterMount && {
        retry: () => void query.refetch({ cancelRefetch: false }),
      }),
  };
}

/** Return fresh results only for requested entity kinds, filtering directory matches locally. */
export function useEntitySearch(context: EntityContext, kinds: readonly EntityKind[], term: string) {
  const t = useWikiT();
  const { apis, scope } = context;
  const queries = useQueries({
    queries: kinds.map((kind) =>
      isDirectoryKind(kind)
        ? directoryQuery(context, kind, t)
        : {
            ...queryOptions,
            queryKey: [...wikiKey(scope), "entity-search", kind, term],
            queryFn: () => searchEntities(apis, scope, kind, term),
          },
    ),
  });
  return {
    items: queries.flatMap((query, index) => {
      const kind = kinds[index];
      if (!kind || !query.isSuccess || !query.isFetchedAfterMount) return [];
      return isDirectoryKind(kind) ? searchDirectory(query.data, term) : query.data;
    }),
    loading: queries.some((query) => !query.isError && (!query.isFetchedAfterMount || query.isPending)),
    error: queries.some((query) => query.isError),
  };
}
