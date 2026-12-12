import { Spinner } from "@kaneo/plugin-sdk/ui";
import {
	useOpenTask,
	usePluginApi,
	useT,
	useTasks,
} from "@kaneo/plugin-sdk/web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { pagePath } from "../contracts.js";
import { WikiButton as Button, LoadState } from "./components.js";
import {
	projectTaskPagesPath,
	type WikiScope,
	wikiFreshness,
	wikiKey,
} from "./wiki-data.js";
import { WikiSelect } from "./wiki-panel-controls.js";

type TaskLinks = { items: { taskId: string }[]; nextOffset: number | null };

export function PageRelations({
	scope,
	pageId,
	canWrite,
}: {
	scope: WikiScope;
	pageId: string;
	canWrite: boolean;
}) {
	const t = useT();
	const api = usePluginApi();
	const openTask = useOpenTask();
	const taskQuery = useTasks(scope.projectId);
	const queryClient = useQueryClient();
	const [taskId, setTaskId] = useState<string | null>(null);
	const headingId = useId();
	const restoreFocus = useRef(false);
	const [adding, setAdding] = useState(false);
	const addTrigger = useRef<HTMLButtonElement>(null);
	const form = useRef<HTMLFormElement>(null);
	useEffect(() => {
		if (adding)
			form.current?.querySelector<HTMLButtonElement>("button")?.focus();
	}, [adding]);
	function cancel() {
		setAdding(false);
		setTaskId(null);
		mutation.reset();
		restoreFocus.current = true;
	}
	const key = wikiKey(scope);
	const links = useQuery({
		...wikiFreshness,
		queryKey: [...key, "page-tasks", pageId],
		queryFn: async () => {
			const tasks: TaskLinks["items"] = [];
			const path = `${pagePath(scope.projectId, pageId)}/tasks`;
			let offset: number | null = 0;
			while (offset !== null) {
				const batch: TaskLinks = await api.get(
					`${path}?cursor=true&limit=1000&offset=${offset}`,
				);
				tasks.push(...batch.items);
				offset = batch.nextOffset;
			}
			return tasks;
		},
	});
	const mutation = useMutation({
		mutationFn: ({ id, link }: { id: string; link: boolean }) => {
			const path = `${projectTaskPagesPath(scope.projectId, id)}/${encodeURIComponent(pageId)}`;
			return link ? api.put(path) : api.delete(path);
		},
		onSuccess: async (_result, { id, link }) => {
			if (link) {
				setTaskId(null);
				setAdding(false);
				restoreFocus.current = true;
			}
			await Promise.all([
				queryClient.invalidateQueries({
					queryKey: [...key, "page-tasks", pageId],
				}),
				queryClient.invalidateQueries({ queryKey: [...key, "task-pages", id] }),
			]);
		},
	});
	useEffect(() => {
		if (!adding && !mutation.isPending && restoreFocus.current) {
			restoreFocus.current = false;
			(addTrigger.current?.disabled
				? document.getElementById(headingId)
				: addTrigger.current
			)?.focus();
		}
	}, [adding, mutation.isPending, headingId]);
	const tasks = taskQuery.error
		? []
		: (taskQuery.data ?? []).filter(
				(task) => task.projectId === scope.projectId,
			);
	const titles = new Map(tasks.map((task) => [task.id, task.title]));
	const linkedIds = new Set(links.data?.map(({ taskId }) => taskId));
	const options = tasks.filter(({ id }) => !linkedIds.has(id));

	return (
		<section aria-labelledby={headingId} className="wiki-work-panel">
			<div className="wiki-panel-heading-row">
				<h3 id={headingId} tabIndex={-1}>
					{t("linkedTasks")}
				</h3>
				{canWrite ? (
					<Button
						aria-label={t("addTask")}
						title={t("addTask")}
						aria-expanded={adding}
						disabled={
							adding ||
							links.isPending ||
							links.isError ||
							taskQuery.isLoading ||
							Boolean(taskQuery.error) ||
							!options.length
						}
						onClick={() => {
							mutation.reset();
							setAdding(true);
						}}
						ref={addTrigger}
						size="icon-xs"
						variant="ghost"
					>
						<Plus aria-hidden="true" size={14} />
					</Button>
				) : null}
			</div>
			{links.isError || links.isPending ? (
				<LoadState error={links.isError} retry={() => void links.refetch()} />
			) : (
				<>
					{links.data.length ? (
						<ul className="wiki-panel-list">
							{links.data.map(({ taskId }) => (
								<li className="wiki-panel-row" key={taskId}>
									{titles.has(taskId) ? (
										<Button
											className="wiki-panel-row-button"
											onClick={() => openTask(taskId)}
											size="sm"
											type="button"
											variant="ghost"
										>
											<Link2 aria-hidden="true" />
											<span>{titles.get(taskId)}</span>
										</Button>
									) : (
										<span className="wiki-panel-meta">
											{t("taskUnavailable")}
										</span>
									)}
									{canWrite ? (
										<Button
											disabled={mutation.isPending}
											onClick={() =>
												mutation.mutate({ id: taskId, link: false })
											}
											size="icon-xs"
											aria-label={t("unlink")}
											title={t("unlink")}
											type="button"
											variant="ghost"
										>
											{mutation.isPending &&
											mutation.variables.id === taskId &&
											!mutation.variables.link ? (
												<Spinner />
											) : (
												<X aria-hidden="true" size={14} />
											)}
										</Button>
									) : null}
								</li>
							))}
						</ul>
					) : (
						<p className="wiki-panel-desc">{t("linkedTasksEmpty")}</p>
					)}
					{canWrite && taskQuery.isLoading ? <LoadState /> : null}
					{canWrite && taskQuery.error ? (
						<p className="wiki-panel-error" role="alert">
							{t("tasksUnavailable")}
						</p>
					) : null}
					{canWrite && adding && options.length ? (
						<form
							className="wiki-panel-inline-form wiki-panel-add-row"
							ref={form}
							onSubmit={(event) => {
								event.preventDefault();
								if (
									!mutation.isPending &&
									taskId &&
									options.some(({ id }) => id === taskId)
								)
									mutation.mutate({ id: taskId, link: true });
							}}
						>
							<WikiSelect
								hideLabel
								disabled={mutation.isPending}
								label={t("addTask")}
								onChange={setTaskId}
								options={options.map(({ id, title }) => ({
									value: id,
									label: title,
								}))}
								placeholder={t("chooseTask")}
								value={taskId}
							/>
							<Button
								disabled={!taskId || mutation.isPending}
								type="submit"
								size="icon-xs"
								aria-label={t("link")}
								title={t("link")}
								variant="ghost"
							>
								{mutation.isPending && mutation.variables.link ? (
									<Spinner />
								) : (
									<Check aria-hidden="true" size={14} />
								)}
							</Button>
							<Button
								type="button"
								size="icon-xs"
								variant="ghost"
								aria-label={t("cancel")}
								title={t("cancel")}
								disabled={mutation.isPending}
								onClick={cancel}
							>
								<X aria-hidden="true" size={14} />
							</Button>
						</form>
					) : null}
					{mutation.isError ? (
						<p className="wiki-panel-error" role="alert">
							{t("saveError")}
						</p>
					) : null}
				</>
			)}
		</section>
	);
}
