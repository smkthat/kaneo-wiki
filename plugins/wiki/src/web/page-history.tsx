import { Button, Separator, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, usePluginApi, useT } from "@kaneo/plugin-sdk/web";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { ChevronRight, History } from "lucide-react";
import { useId, useState } from "react";
import { pagePath, type Revision, type WikiPage } from "../contracts.js";
import { LoadState } from "./components.js";
import { WikiEditor } from "./editor/wiki-editor.js";
import { type WikiScope, wikiFreshness, wikiKey } from "./wiki-data.js";
import { WikiConfirm } from "./wiki-panel-controls.js";

const REVISION_BATCH = 20;

export function PageHistory({
	scope,
	page,
	canRestore,
	onClose,
	onAssetClick,
}: {
	scope: WikiScope;
	page: WikiPage;
	canRestore: boolean;
	onClose: () => void;
	onAssetClick: (path: string) => void;
}) {
	const t = useT();
	const api = usePluginApi();
	const client = useQueryClient();
	const [selected, setSelected] = useState<number>();
	const [restoreTrigger, setRestoreTrigger] =
		useState<HTMLButtonElement | null>(null);
	const headingId = useId();
	const previewId = useId();
	const path = `${pagePath(scope.projectId, page.id)}/revisions`;
	const key = wikiKey(scope);
	const history = useInfiniteQuery({
		...wikiFreshness,
		queryKey: [...key, "revisions", page.id],
		initialPageParam: null as number | null,
		queryFn: ({ pageParam }) =>
			api.get<Revision[]>(
				`${path}?limit=${REVISION_BATCH}${pageParam ? `&before=${pageParam}` : ""}`,
			),
		getNextPageParam: (batch) =>
			batch.length === REVISION_BATCH ? batch.at(-1)?.revision : undefined,
	});
	const restore = useMutation({
		mutationFn: (revision: number) =>
			api.post<WikiPage>(`${path}/${revision}/restore`, {
				expectedRevision: page.revision,
			}),
		onSuccess: async (current) => {
			client.setQueryData([...key, "page", current.id], current);
			await client.invalidateQueries({ queryKey: key });
			onClose();
		},
		onError: (error) => {
			if (isPluginApiError(error) && error.status === 409)
				void client.invalidateQueries({ queryKey: key });
		},
	});
	const revisions = history.data?.pages.flat() ?? [];
	const preview = revisions.find(({ revision }) => revision === selected);
	const date = new Intl.DateTimeFormat(t("locale"), {
		dateStyle: "medium",
		timeStyle: "short",
	});

	return (
		<section
			aria-labelledby={headingId}
			className="wiki-work-panel wiki-work-panel--card"
		>
			<div className="wiki-panel-heading-row">
				<h2 id={headingId}>{t("history")}</h2>
				<Button onClick={onClose} size="sm" type="button" variant="outline">
					{t("close")}
				</Button>
			</div>
			{history.isPending ||
			(history.isError && !history.isFetchNextPageError) ? (
				<LoadState
					error={history.isError}
					retry={() => void history.refetch()}
				/>
			) : revisions.length ? (
				<>
					<ul className="wiki-panel-list">
						{revisions.map(({ revision, title, createdAt }) => (
							<li className="wiki-panel-row" key={revision}>
								<Button
									aria-controls={selected === revision ? previewId : undefined}
									aria-expanded={selected === revision}
									className="wiki-panel-revision"
									onClick={() => {
										restore.reset();
										setSelected(selected === revision ? undefined : revision);
									}}
									size="sm"
									type="button"
									variant="ghost"
								>
									<span className="wiki-panel-revision-name">
										<ChevronRight aria-hidden="true" size={16} />
										<span>
											{t("revision", { number: revision })} · {title}
										</span>
									</span>
									<time className="wiki-panel-meta" dateTime={createdAt}>
										{date.format(new Date(createdAt))}
									</time>
								</Button>
								{preview?.revision === revision ? (
									<div className="wiki-panel-preview" id={previewId}>
										<Separator />
										<h3 className="wiki-panel-subheading">{preview.title}</h3>
										<WikiEditor
											editable={false}
											key={preview.revision}
											onAssetClick={onAssetClick}
											value={preview.content}
										/>
										{canRestore && preview.revision !== page.revision ? (
											<Button
												disabled={restore.isPending}
												onClick={(event) => {
													restore.reset();
													setRestoreTrigger(event.currentTarget);
												}}
												size="sm"
												type="button"
												variant="outline"
											>
												{t("restoreRevision")}
											</Button>
										) : null}
									</div>
								) : null}
							</li>
						))}
					</ul>
					{history.hasNextPage ? (
						<Button
							className="wiki-panel-align-start"
							disabled={history.isFetching}
							onClick={() => void history.fetchNextPage()}
							size="sm"
							type="button"
							variant="outline"
						>
							{history.isFetching ? <Spinner /> : null}
							{t(history.isFetching ? "loading" : "olderRevisions")}
						</Button>
					) : null}
					{history.isFetchNextPageError ? (
						<p className="wiki-panel-error" role="alert">
							{t("loadError")}
						</p>
					) : null}
				</>
			) : (
				<div className="wiki-panel-empty wiki-panel-empty--centered">
					<div className="wiki-panel-empty-icon">
						<History aria-hidden="true" size={18} />
					</div>
					<p>{t("historyEmpty")}</p>
				</div>
			)}
			<WikiConfirm
				confirmLabel={t("restoreRevision")}
				description={t("restoreRevisionConfirm")}
				error={
					restore.isError
						? t(
								isPluginApiError(restore.error) && restore.error.status === 409
									? "restoreConflict"
									: "saveError",
							)
						: undefined
				}
				onConfirm={() => {
					if (canRestore && preview && preview.revision !== page.revision)
						restore.mutate(preview.revision);
				}}
				onOpenChange={(open) => {
					if (!open) setRestoreTrigger(null);
				}}
				open={restoreTrigger !== null}
				pending={restore.isPending}
				returnFocus={restoreTrigger}
				title={t("restoreRevision")}
			/>
		</section>
	);
}
