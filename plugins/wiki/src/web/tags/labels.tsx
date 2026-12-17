import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	type KeyboardEvent,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { projectPath } from "../../contracts.js";
import type { LabelValue } from "../../domain/input.js";
import { patchTags, readTags, tagKey } from "../../domain/tags.js";
import {
	projectRead,
	workspacePath,
	useWorkspaceApi,
	wikiKey,
	type WikiScope,
} from "../wiki-data.js";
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
				api.get<LabelRow[]>(
					workspacePath(
						projectPath(scope.projectId) + "/tags",
						scope.workspaceId,
					),
				),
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
					workspacePath(
						projectPath(scope.projectId) + "/tags/access",
						scope.workspaceId,
					),
				),
				client,
				scope,
			),
		refetchOnMount: "always",
	});
}
export function LabelChip({ name, color }: { name: string; color?: string }) {
	return (
		<span className="wiki-label-chip">
			<i aria-hidden="true" style={{ backgroundColor: color ?? "#78716c" }} />
			{name}
		</span>
	);
}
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
export function LabelColor({
	value,
	onChange,
}: {
	value: string;
	onChange: (color: string) => void;
}) {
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
			else if (opener instanceof HTMLElement && opener.isConnected)
				opener.focus({ preventScroll: true });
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
export function dismissLabelPicker(
	event: KeyboardEvent<HTMLFieldSetElement>,
	open: boolean,
	close: () => void,
) {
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
		[error, fail] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const restoreInput = useCallback(() => {
		input.current?.focus({ preventScroll: true });
		setFocus(false);
	}, []);
	if (color !== null && (!onChange || !rights.data?.create || !names))
		setColor(null);
	if (!names) return onChange ? <p role="status">{t("labelRepair")}</p> : null;
	const choices = [
		...(directory.data ?? []),
		...pending.filter(
			(p) =>
				!p.id &&
				!directory.data?.some((tag) => tagKey(tag.name) === tagKey(p.name)),
		),
	];
	const existing = choices.find((tag) => tagKey(tag.name) === tagKey(query));
	function apply(next: string[], change: LabelValue | string) {
		try {
			const key = tagKey(typeof change === "string" ? change : change.name);
			const selection = pending.filter((p) => tagKey(p.name) !== key);
			if (typeof change !== "string") selection.push(change);
			onChange?.(patchTags(source, next), selection);
			search("");
			fail(false);
			input.current?.focus();
		} catch {
			fail(true);
		}
	}
	const select = ({ name, color, id }: LabelValue) => {
		if (!names.some((n) => tagKey(n) === tagKey(name)))
			apply([...names, name], { name, color, id });
	};
	const chips = names.map((name) => {
		const chip = (
			<LabelChip
				key={name}
				name={name}
				color={choices.find((tag) => tagKey(tag.name) === tagKey(name))?.color}
			/>
		);
		return onChange ? (
			<button
				type="button"
				key={name}
				aria-label={t("labelDetach", { name })}
				onClick={() =>
					apply(
						names.filter((n) => n !== name),
						name,
					)
				}
			>
				{chip} ×
			</button>
		) : (
			<span key={name}>{chip}</span>
		);
	});
	if (!onChange) return <div className="wiki-labels">{chips}</div>;
	return (
		<fieldset
			className="wiki-label-editor"
			aria-label={t("labels")}
			onKeyDown={(e) => dismissLabelPicker(e, focus, () => setFocus(false))}
		>
			<div className="wiki-label-field">
				{chips}
				<input
					ref={input}
					aria-label={t("labels")}
					placeholder={t("labelAdd")}
					value={query}
					onFocus={() => setFocus(true)}
					onClick={() => setFocus(true)}
					onChange={(e) => {
						setFocus(true);
						search(e.target.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter" && !e.nativeEvent.isComposing) {
							e.preventDefault();
							if (existing) select(existing);
							else if (query.trim() && rights.data?.create)
								setColor(palette[0]);
						}
					}}
				/>
			</div>
			{focus && (
				<div className="wiki-label-options">
					{choices
						.filter(
							(tag) =>
								!names.some((n) => tagKey(n) === tagKey(tag.name)) &&
								tagKey(tag.name).includes(tagKey(query)),
						)
						.map((tag) => (
							<button type="button" key={tag.name} onClick={() => select(tag)}>
								<LabelChip {...tag} />
							</button>
						))}
					{!existing && rights.data?.create && query.trim() && (
						<button type="button" onClick={() => setColor(palette[0])}>
							{t("labelCreate", { name: query.trim() })}
						</button>
					)}
				</div>
			)}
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
