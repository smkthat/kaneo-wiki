import {
	useCurrentUser,
	useKaneoApi,
	usePluginApi,
	useT,
	type WorkspacePageProps,
} from "@kaneo/plugin-sdk/web";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	type PageSummary,
	type ProjectAccess,
	type ProjectRef,
	pagePath,
	projectPath,
	type WikiPage,
} from "../contracts.js";
import {
	LoadState,
	WikiButton,
	WikiEmptyState,
	WikiIcon,
} from "./components.js";
import { WikiEntityProvider } from "./editor/entities/index.js";
import { LivePageForm } from "./live/live-page-form.js";
import { hasPendingSession } from "./live/session.js";
import { useWikiNavigation } from "./navigation.js";
import { hasDraft, PageForm } from "./page-form.js";
import { pageForest } from "./page-tree.js";
import {
	authorizedRead,
	fetchPages,
	type WikiScope,
	wikiFreshness,
	wikiKey,
} from "./wiki-data.js";
import { WikiDocument } from "./wiki-document.js";
import { WikiLayout } from "./wiki-layout.js";
import { WikiConfirm } from "./wiki-panel-controls.js";
import { WikiSidebar } from "./wiki-sidebar.js";
import { WikiTrash } from "./wiki-trash.js";

export function WikiWorkspacePage({ workspaceId }: WorkspacePageProps) {
	const user = useCurrentUser();
	return user ? (
		<WikiWorkspace
			key={`${user.id}/${workspaceId}`}
			userId={user.id}
			workspaceId={workspaceId}
		/>
	) : (
		<div className="wiki-root">
			<div className="wiki-document">
				<LoadState skeleton="document" />
			</div>
		</div>
	);
}

function WikiWorkspace({
	workspaceId,
	userId,
}: {
	workspaceId: string;
	userId: string;
}) {
	const t = useT();
	const api = useKaneoApi();
	const navigation = useWikiNavigation(workspaceId);
	const projectsQuery = useQuery({
		...wikiFreshness,
		queryKey: ["wiki", userId, workspaceId, "projects"],
		queryFn: () =>
			authorizedRead(
				api.get<ProjectRef[]>(
					`/project?workspaceId=${encodeURIComponent(workspaceId)}`,
				),
			),
	});
	const projects = (projectsQuery.data ?? []).filter(
		(item) => item.workspaceId === workspaceId,
	);
	const project = projects.find(
		({ id }) => id === navigation.selection.projectId,
	);

	return (
		<div className="wiki-root">
			<WikiConfirm
				confirmLabel={t("discardDraft")}
				description={
					navigation.pending ? t(navigation.pending.messageKey) : undefined
				}
				destructive
				onConfirm={navigation.discardAndLeave}
				onOpenChange={(open) => {
					if (!open) navigation.cancelLeave();
				}}
				open={navigation.pending !== null}
				returnFocus={navigation.pending?.trigger}
				title={t("discardDraft")}
			/>
			{!projectsQuery.isFetchedAfterMount ||
			projectsQuery.isPending ||
			!projectsQuery.data ? (
				<div className="wiki-document">
					<LoadState
						error={projectsQuery.isError || projectsQuery.data === null}
						retry={() => void projectsQuery.refetch()}
						skeleton="document"
					/>
				</div>
			) : project ? (
				<ProjectView
					key={project.id}
					navigation={navigation}
					project={project}
					projects={projects}
					scope={{
						userId,
						workspaceId,
						projectId: project.id,
						projectSlug: project.slug,
					}}
				/>
			) : (
				<WikiLayout
					storageKey={`wiki-sidebar-width:${userId}:${workspaceId}`}
					sidebar={(closeSidebar) => (
						<WikiSidebar
							onNavigate={closeSidebar}
							onProject={navigation.navigate}
							projectId={null}
							projects={projects}
							workspaceId={workspaceId}
						/>
					)}
				>
					<div className="wiki-main">
						<WikiEmptyState
							description={t(
								navigation.selection.projectId
									? "projectUnavailable"
									: projects.length
										? "chooseProjectDescription"
										: "noProjects",
							)}
							title={t("documentation")}
						/>
					</div>
				</WikiLayout>
			)}
		</div>
	);
}

type ViewMode =
	| { kind: "trash" }
	| { kind: "edit"; id: string }
	| { kind: "new"; parentId: string | null };

function ProjectView({
	navigation,
	project,
	projects,
	scope,
}: {
	navigation: ReturnType<typeof useWikiNavigation>;
	project: ProjectRef;
	projects: ProjectRef[];
	scope: WikiScope;
}) {
	const t = useT();
	const api = usePluginApi();
	const key = wikiKey(scope);
	const projectApi = projectPath(project.id);
	const requestedPageId = navigation.selection.pageId;
	const [view, setView] = useState<{
		pageId: string | null;
		mode: ViewMode;
	} | null>(null);
	const [search, setSearch] = useState("");
	const [query, setQuery] = useState("");
	const mode = view?.pageId === requestedPageId ? view.mode : undefined;
	const access = useQuery({
		...wikiFreshness,
		queryKey: [...key, "access"],
		queryFn: () =>
			authorizedRead(api.get<ProjectAccess>(`${projectApi}/access`)),
	});
	const allowed = access.isFetchedAfterMount && !!access.data;
	const canWrite = allowed && !!access.data?.canWrite;
	const pages = useQuery({
		...wikiFreshness,
		queryKey: [...key, "pages"],
		enabled: allowed,
		queryFn: () =>
			authorizedRead(
				fetchPages<PageSummary>((path) => api.get(path), `${projectApi}/pages`),
			),
	});
	const results = useQuery({
		...wikiFreshness,
		queryKey: [...key, "search", query],
		enabled: allowed && Boolean(query),
		queryFn: () =>
			authorizedRead(
				fetchPages<PageSummary>(
					(path) => api.get(path),
					`${projectApi}/pages`,
					query,
				),
			),
	});
	const tree = useMemo(() => pageForest(pages.data ?? []), [pages.data]);
	// Keep the implicit selection stable if the tree is reordered during a review.
	const [implicitId, setImplicitId] = useState<string>();
	const implicit = pages.data?.some(({ id }) => id === implicitId)
		? implicitId
		: tree[0]?.page.id;
	useEffect(() => {
		setImplicitId(requestedPageId ? undefined : implicit);
	}, [requestedPageId, implicit]);
	const pageId =
		mode?.kind === "edit" ? mode.id : (requestedPageId ?? implicit ?? null);
	const selected = useQuery({
		...wikiFreshness,
		queryKey: [...key, "page", pageId],
		refetchInterval: mode?.kind ? false : 1500,
		enabled: allowed && Boolean(pageId),
		queryFn: () =>
			authorizedRead(api.get<WikiPage>(pagePath(project.id, pageId ?? ""))),
	});
	const document = selected.data;
	const formKey = JSON.stringify([scope.workspaceId, scope.projectId, pageId]);
	const [suppressedDraft, setSuppressedDraft] = useState<string>();
	const main = useRef<HTMLElement>(null);
	const trashTrigger = useRef<HTMLButtonElement>(null);
	const restoreDocumentFocus = useRef(false);
	const editing =
		canWrite &&
		(mode?.kind === "edit" ||
			(!mode &&
				suppressedDraft !== formKey &&
				(hasDraft(scope.userId, formKey) ||
					hasPendingSession(JSON.stringify([scope.userId, formKey])))));
	// Keep the recovered editor mounted after the pending entry is consumed.
	useLayoutEffect(() => {
		if (editing && !mode && pageId)
			setView({ pageId: requestedPageId, mode: { kind: "edit", id: pageId } });
	}, [editing, mode, pageId, requestedPageId]);
	const searchTerm = search.trim();
	const searching = Boolean(searchTerm);
	const subtree = searching ? results : pages;

	useEffect(() => {
		const timeout = window.setTimeout(() => setQuery(searchTerm), 220);
		return () => window.clearTimeout(timeout);
	}, [searchTerm]);

	useLayoutEffect(() => {
		if (editing || mode?.kind || !restoreDocumentFocus.current) return;
		restoreDocumentFocus.current = false;
		const container = main.current;
		const heading = container?.querySelector<HTMLElement>('h1[tabindex="-1"]');
		(heading ?? container)?.focus();
	}, [editing, mode?.kind]);

	function show(next: ViewMode) {
		navigation.confirmLeave(() =>
			setView({ pageId: requestedPageId, mode: next }),
		);
	}

	function close() {
		setView(null);
		setSuppressedDraft(formKey);
	}

	function closeForm() {
		restoreDocumentFocus.current = true;
		close();
	}

	function closeTrash() {
		const trigger = trashTrigger.current;
		if (trigger?.getClientRects().length) {
			close();
			trigger.focus();
		} else {
			closeForm();
		}
	}

	return (
		<WikiEntityProvider scope={scope} confirmNavigate={navigation.confirmLeave}>
			<WikiLayout
				storageKey={`wiki-sidebar-width:${scope.userId}:${scope.workspaceId}`}
				sidebar={(closeSidebar) => (
					<WikiSidebar
						onNavigate={closeSidebar}
						onProject={navigation.navigate}
						projectId={project.id}
						projects={projects}
						tree={
							allowed
								? {
										nodes: tree,
										currentId: mode?.kind === "trash" ? null : pageId,
										search,
										onSearch: setSearch,
										results: results.data ?? undefined,
										loading:
											(searching && searchTerm !== query) || subtree.isPending,
										error:
											(!searching || searchTerm === query) &&
											(subtree.isError || subtree.data === null),
										retry: () => void subtree.refetch(),
										onNew: canWrite
											? () => show({ kind: "new", parentId: null })
											: undefined,
										trashOpen: mode?.kind === "trash",
										trashTrigger,
										onTrash: () =>
											mode?.kind === "trash"
												? closeTrash()
												: show({ kind: "trash" }),
										onPage: () => navigation.confirmLeave(close),
									}
								: undefined
						}
						workspaceId={scope.workspaceId}
					/>
				)}
			>
				<section
					aria-label={t("documentation")}
					className="wiki-main"
					key={pageId}
					ref={main}
					tabIndex={-1}
				>
					<div className="wiki-document">
						{allowed && !mode && selected.isError && document && (
							<p role="status" className="wiki-editor-notice">
								{t("liveLastSaved")}
							</p>
						)}
						{!allowed ? (
							access.data === null ? (
								<p className="wiki-feedback" role="alert">
									{t("projectUnavailable")}
								</p>
							) : (
								<LoadState
									error={access.isError}
									retry={() => void access.refetch()}
									skeleton="document"
								/>
							)
						) : mode?.kind === "trash" ? (
							<WikiTrash
								canWrite={canWrite}
								onClose={closeTrash}
								onRestore={(id) => {
									close();
									navigation.navigate(project.id, id);
								}}
								pages={pages.data ?? []}
								scope={scope}
							/>
						) : mode?.kind === "new" && canWrite ? (
							<PageForm
								formKey={JSON.stringify([
									scope.workspaceId,
									scope.projectId,
									"new",
									mode.parentId,
								])}
								guard={navigation.guard}
								key={`new:${mode.parentId ?? ""}`}
								onCancel={closeForm}
								onLeave={close}
								onSave={(page) => {
									close();
									navigation.navigate(project.id, page.id);
								}}
								parentId={mode.parentId}
								scope={scope}
							/>
						) : !editing && !requestedPageId && !pages.data ? (
							<LoadState
								error={pages.isError || pages.data === null}
								retry={() => void pages.refetch()}
								skeleton="document"
							/>
						) : !pageId ? (
							<WikiEmptyState
								description={t("empty")}
								title={t("documentation")}
							>
								{canWrite ? (
									<WikiButton
										onClick={() => show({ kind: "new", parentId: null })}
										primary
									>
										<WikiIcon name="plus" />
										{t("newPage")}
									</WikiButton>
								) : null}
							</WikiEmptyState>
						) : document === null ? (
							<p className="wiki-feedback" role="alert">
								{t("unavailable")}
							</p>
						) : selected.isError && !document ? (
							<LoadState error retry={() => void selected.refetch()} />
						) : selected.isPending || !document ? (
							<LoadState skeleton="document" />
						) : editing ? (
							<LivePageForm
								formKey={formKey}
								guard={navigation.guard}
								key={pageId}
								onCancel={closeForm}
								onLeave={close}
								onSave={close}
								page={document}
								parentId={document.parentId}
								scope={scope}
							/>
						) : (
							<WikiDocument
								guard={navigation.guard}
								canRestore={allowed && !!access.data?.canRestore}
								canWrite={canWrite}
								key={pageId}
								onEdit={() => show({ kind: "edit", id: pageId })}
								onNewChild={() => show({ kind: "new", parentId: pageId })}
								onTrash={() => navigation.navigate(project.id)}
								page={document}
								pages={pages.data ?? []}
								projectName={project.name}
								scope={scope}
							/>
						)}
					</div>
				</section>
			</WikiLayout>
		</WikiEntityProvider>
	);
}
