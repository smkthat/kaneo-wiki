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
	isUnavailable,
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
	try {
		const result = new Map<string, T>();
		for (let offset = 0; ; offset += limit) {
			const list = await api.get<T[]>(
				`${path}?limit=${limit}&offset=${offset}`,
			);
			for (const item of list) result.set(item.id, item);
			if (list.length < limit) return [...result.values()];
		}
	} catch (error) {
		// Replace cached data on denial so a later network failure cannot
		// expose review content from before access was revoked.
		if (isUnavailable(error)) return null;
		throw error;
	}
}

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
	const threads = useQuery({
		...settings,
		queryKey: [...key, "threads"],
		queryFn: async () => {
			const rows = await all<ReviewThread>(api, `${path}/threads`, 100);
			return rows && { requestedRevision: page.revision, rows };
		},
	});
	const { refetch } = threads;
	const requestedRevision = threads.data?.requestedRevision;
	useEffect(() => {
		if (requestedRevision === undefined || requestedRevision === page.revision)
			return;
		const timer = setTimeout(() => void refetch(), 350);
		return () => clearTimeout(timer);
	}, [page.revision, requestedRevision, refetch]);
	const suggestions = useQuery({
		...settings,
		queryKey: [...key, "suggestions"],
		queryFn: () => all<ReviewSuggestion>(api, `${path}/suggestions`, 50),
	});
	const reload = () => client.invalidateQueries({ queryKey: key });
	const mutation = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (run: Request) => run(api, path),
		onSuccess: reload,
		onError: (error) => {
			if (!isPluginApiError(error)) return;
			if (error.status === 401 || error.status === 403) {
				void client.cancelQueries({ queryKey: key });
				client.setQueriesData({ queryKey: key }, () => null);
			}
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
	const denied = threads.data === null || suggestions.data === null;
	const ready =
		!!threads.data &&
		!!suggestions.data &&
		threads.isFetchedAfterMount &&
		suggestions.isFetchedAfterMount;
	const refreshFailed = threads.isError || suggestions.isError;
	const failed = denied || (refreshFailed && !ready);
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
		threads: ready ? (threads.data?.rows ?? noThreads) : noThreads,
		anchorsPending: !failed && (!ready || requestedRevision !== page.revision),
		suggestions: ready ? (suggestions.data ?? []) : [],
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
