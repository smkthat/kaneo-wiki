import {
	type ApiClient,
	isPluginApiError,
	usePluginApi,
} from "@kaneo/plugin-sdk/web";
import { useMemo } from "react";
import { projectPath } from "../contracts.js";

export const wikiFreshness = {
	refetchOnMount: "always",
	refetchOnWindowFocus: "always",
} as const;

export type WikiScope = {
	userId: string;
	workspaceId: string;
	projectId: string;
	projectSlug?: string;
};

export function wikiKey(scope: WikiScope) {
	return ["wiki", scope.userId, scope.workspaceId, scope.projectId] as const;
}

// Keep the originating workspace with the operation even if the host moves
// the project while this editor, review panel or settings tab remains open.
export function useWorkspaceApi({ workspaceId }: WikiScope) {
	const api = usePluginApi();
	return useMemo<ApiClient>(() => {
		const scoped = (path: string) => {
			const index = path.indexOf("?");
			const base = index < 0 ? path : path.slice(0, index);
			const query = new URLSearchParams(index < 0 ? "" : path.slice(index + 1));
			query.set("expectedWorkspaceId", workspaceId);
			return `${base}?${query}`;
		};
		return {
			get: (path) => api.get(path),
			post: (path, body) => api.post(scoped(path), body),
			put: (path, body) => api.put(scoped(path), body),
			patch: (path, body) => api.patch(scoped(path), body),
			delete: (path) => api.delete(scoped(path)),
		};
	}, [api, workspaceId]);
}

export function projectTaskPagesPath(projectId: string, taskId: string) {
	return `${projectPath(projectId)}/tasks/${encodeURIComponent(taskId)}/pages`;
}

export function isUnavailable(error: unknown) {
	return isPluginApiError(error) && [401, 403, 404].includes(error.status);
}

// A denied request must replace the last successful query result. Otherwise a
// subsequent transport error can make a previously hidden document reappear.
export async function authorizedRead<T>(
	request: Promise<T>,
	onDenied?: () => void,
): Promise<T | null> {
	try {
		return await request;
	} catch (error) {
		if (!isUnavailable(error)) throw error;
		onDenied?.();
		return null;
	}
}

export async function fetchPages<T>(
	get: (path: string) => Promise<T[]>,
	path: string,
	search = "",
) {
	const pageSize = 1000;
	const results: T[] = [];
	for (let offset = 0; ; offset += pageSize) {
		const query = new URLSearchParams({
			limit: String(pageSize),
			offset: String(offset),
		});
		if (search) query.set("q", search);
		const batch = await get(`${path}?${query}`);
		results.push(...batch);
		if (batch.length < pageSize) return results;
	}
}
