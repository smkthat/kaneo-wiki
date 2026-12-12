import {
	type ApiClient,
	isPluginApiError,
	useKaneoApi,
	usePluginApi,
} from "@kaneo/plugin-sdk/web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import { pagePath, type WikiPage } from "../../contracts.js";
import type {
	ReviewDecision,
	ReviewSuggestion,
	ReviewThread,
} from "../../review.js";
import {
	authorizedRead,
	type WikiScope,
	wikiFreshness,
	wikiKey,
} from "../wiki-data.js";
import type { Member } from "./model.js";

export type ReviewProps = {
	scope: WikiScope;
	page: WikiPage;
	editor?: Editor | null;
	flush?: () => Promise<WikiPage>;
	onAccepted?: (page: WikiPage) => void;
	onBusyChange?: (busy: boolean) => void;
	unsaved?: boolean;
};
type Request = (api: ApiClient, path: string) => Promise<unknown>;

async function all<T extends { id: string }>(
	api: ApiClient,
	path: string,
	limit: number,
) {
	const result = new Map<string, T>();
	for (let offset = 0; ; offset += limit) {
		const list = await api.get<T[]>(`${path}?limit=${limit}&offset=${offset}`);
		for (const item of list) result.set(item.id, item);
		if (list.length < limit) return [...result.values()];
	}
}

type Summary = {
	revision: number;
	pending: number;
	anchors: Pick<ReviewThread, "id" | "mappedAnchor">[];
};
const noThreads: ReviewThread[] = [];
export function useReview(
	{ scope, page, flush, onAccepted }: ReviewProps,
	open: boolean,
) {
	const api = usePluginApi(),
		kaneo = useKaneoApi(),
		client = useQueryClient();
	const root = wikiKey(scope);
	const key = [...root, "review", page.id];
	const path = `${pagePath(scope.projectId, page.id)}/review`;
	const settings = {
		...wikiFreshness,
		retry: false,
		gcTime: 0,
		refetchInterval: open ? 8_000 : 25_000,
	};
	const members = useQuery({
		...wikiFreshness,
		enabled: open,
		queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
		queryFn: () =>
			kaneo.get<Member[]>(
				`/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
			),
		retry: false,
	});
	function revoke() {
		// Inactive sibling queries stay mounted when the dialog is closed.
		void client.cancelQueries({ queryKey: key });
		client.setQueriesData({ queryKey: key }, () => null);
	}
	const summary = useQuery({
		...settings,
		enabled: !open,
		queryKey: [...key, "summary"],
		queryFn: () => authorizedRead(api.get<Summary>(`${path}/summary`), revoke),
	});
	const threads = useQuery({
		...settings,
		enabled: open,
		queryKey: [...key, "threads"],
		queryFn: async () => {
			const rows = await authorizedRead(
				all<ReviewThread>(api, `${path}/threads`, 100),
				revoke,
			);
			return rows && { requestedRevision: page.revision, rows };
		},
	});
	const refetch = open ? threads.refetch : summary.refetch;
	const requestedRevision = open
		? threads.data?.requestedRevision
		: summary.data?.revision;
	useEffect(() => {
		if (requestedRevision === undefined || requestedRevision === page.revision)
			return;
		const timer = setTimeout(() => void refetch(), 350);
		return () => clearTimeout(timer);
	}, [page.revision, requestedRevision, refetch]);
	const suggestions = useQuery({
		...settings,
		enabled: open,
		queryKey: [...key, "suggestions"],
		queryFn: () =>
			authorizedRead(
				all<ReviewSuggestion>(api, `${path}/suggestions`, 50),
				revoke,
			),
	});
	const reload = () => client.invalidateQueries({ queryKey: key });
	const mutation = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (run: Request) => run(api, path),
		onSuccess: reload,
		onError: (error) => {
			if (!isPluginApiError(error)) return;
			if (error.status === 401 || error.status === 403) revoke();
			if (error.status === 409)
				void client.invalidateQueries({ queryKey: root });
		},
	});
	const error = mutation.error;
	const conflict = isPluginApiError(error) && error.status === 409;
	const trouble = error
		? conflict
			? "The page or review changed, or these edits overlap. Check the latest version and review the changes separately."
			: "Could not save your review. Check your access and try again."
		: null;
	const denied = open
		? threads.data === null || suggestions.data === null
		: summary.data === null;
	const ready =
		open &&
		!!threads.data &&
		!!suggestions.data &&
		threads.isFetchedAfterMount &&
		suggestions.isFetchedAfterMount;
	const refreshFailed = open
		? threads.isError || suggestions.isError
		: summary.isError;
	const failed = denied || (refreshFailed && !ready);
	const discussions = ready ? (threads.data?.rows ?? noThreads) : noThreads;
	const proposals = ready ? (suggestions.data ?? []) : [];
	async function decide(input: ReviewDecision) {
		await mutation.mutateAsync(async (api, path) => {
			if (flush && (await flush()).revision !== input.expectedRevision) {
				throw Object.assign(new Error("Page changed"), { status: 409 });
			}
			const saved = await api.post<WikiPage>(`${path}/decisions`, input);
			if (input.decision === "accept") {
				client.setQueryData([...root, "page", saved.id], saved);
				void client.invalidateQueries({
					queryKey: [...root, "revisions", saved.id],
				});
				void client.invalidateQueries({ queryKey: [...root, "pages"] });
				onAccepted?.(saved);
			}
		});
	}
	return {
		scope,
		page,
		ready,
		failed,
		denied,
		conflict,
		refreshFailed,
		reload,
		decide,
		threads: discussions,
		anchors: open ? discussions : (summary.data?.anchors ?? noThreads),
		count: open
			? discussions.filter((t) => !t.resolvedAt).length +
				proposals.filter((s) => s.status === "pending").length
			: (summary.data?.pending ?? 0),
		anchorsPending: !denied && requestedRevision !== page.revision,
		suggestions: proposals,
		names: new Map(
			(members.isError ? [] : (members.data ?? [])).map((row) => [
				row.id,
				row.name,
			]),
		),
		trouble,
		pending: mutation.isPending,
		reset: mutation.reset,
		save: mutation.mutateAsync,
	};
}
export type ReviewData = ReturnType<typeof useReview>;
