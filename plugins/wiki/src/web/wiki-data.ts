import { isPluginApiError } from "@kaneo/plugin-sdk/web";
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
