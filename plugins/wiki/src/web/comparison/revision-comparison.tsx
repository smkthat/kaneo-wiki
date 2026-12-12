import { Button } from "@kaneo/plugin-sdk/ui";
import { ArrowLeftRight, ChevronDown, ChevronUp, CodeXml } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Revision } from "../../contracts.js";
import { WikiSelect } from "../wiki-panel-controls.js";
import { compareRevisions } from "./revision-diff.js";
import { type PreviewContext, RevisionPreview } from "./revision-preview.js";

// Use Tiptap's toggle so the disclosure controls and hidden content stay in sync.
function revealDetails(item: HTMLElement, pane: Element) {
	for (
		let node: HTMLElement | null = item;
		node && node !== pane;
		node = node.parentElement
	) {
		if (
			node.dataset.type === "details" &&
			!node.classList.contains("is-open")
		) {
			node.querySelector<HTMLButtonElement>(":scope > button")?.click();
		}
	}
}

export function RevisionComparison({
	selected,
	baseline,
	options,
	onBaseline,
	onSwap,
	...context
}: PreviewContext & {
	selected: Revision;
	baseline: Revision;
	options: { label: string; value: string }[];
	onBaseline: (id: number) => void;
	onSwap: () => void;
}) {
	const [asSource, setAsSource] = useState(false);
	const diff = useMemo(
		() => compareRevisions(baseline, selected, asSource),
		[baseline, selected, asSource],
	);
	const panes = useRef<HTMLDivElement>(null);
	const pair = `${baseline.revision}-${selected.revision}-${asSource}`;
	const [cursor, setCursor] = useState({ pair, index: 0 });
	const total = diff.changes.length;
	const current = useMemo(
		() =>
			cursor.pair === pair && cursor.index < total
				? cursor
				: { pair, index: 0 },
		[cursor, pair, total],
	);
	function move(delta: number) {
		setCursor({ pair, index: (current.index + delta + total) % total });
	}
	useEffect(() => {
		if (!total) return;
		const frame = requestAnimationFrame(() => {
			if (!panes.current) return;
			const root = panes.current;
			for (const element of root.querySelectorAll("[data-history-active]"))
				element.removeAttribute("data-history-active");
			for (const pane of root.querySelectorAll(".wiki-history-body")) {
				const items = pane.querySelectorAll<HTMLElement>(
					`[data-wiki-change="${current.index}"]`,
				);
				for (const item of items) {
					revealDetails(item, pane);
					item.dataset.historyActive = "";
				}
				items[0]?.scrollIntoView?.({ block: "center", inline: "nearest" });
			}
		});
		return () => cancelAnimationFrame(frame);
	}, [current, total]);
	return (
		<>
			<div className="wiki-history-controls">
				<div className="wiki-history-pair">
					<WikiSelect
						label="Compare from"
						hideLabel
						placeholder="Revision"
						options={options}
						value={String(baseline.revision)}
						onChange={(value) => {
							if (value) onBaseline(Number(value));
						}}
					/>
					<Button
						aria-label="Swap revisions"
						title="Swap revisions"
						onClick={onSwap}
						type="button"
						variant="ghost"
						size="icon-sm"
					>
						<ArrowLeftRight size={14} />
					</Button>
					<strong>Revision {selected.revision}</strong>
					<Button
						type="button"
						aria-label="Compare Markdown source"
						title="Compare Markdown source"
						aria-pressed={asSource}
						variant={asSource ? "secondary" : "ghost"}
						size="icon-sm"
						onClick={() => setAsSource(!asSource)}
					>
						<CodeXml size={15} />
					</Button>
				</div>
				{total ? (
					<div className="wiki-history-navigation">
						<span aria-live="polite" aria-atomic="true">
							{diff.changes[current.index]} · {current.index + 1} of {total}
						</span>
						<Button
							aria-label="Previous change"
							title="Previous change"
							type="button"
							variant="ghost"
							size="icon-sm"
							onClick={() => move(-1)}
						>
							<ChevronUp size={15} />
						</Button>
						<Button
							aria-label="Next change"
							title="Next change"
							type="button"
							variant="ghost"
							size="icon-sm"
							onClick={() => move(1)}
						>
							<ChevronDown size={15} />
						</Button>
					</div>
				) : (
					<span className="wiki-panel-meta" role="status">
						{baseline.materials && selected.materials
							? "No changes"
							: "No content changes"}
					</span>
				)}
			</div>
			<div className="wiki-history-panes" ref={panes} key={pair}>
				<RevisionPreview
					{...context}
					side="before"
					value={baseline}
					diff={diff.before}
				/>
				<RevisionPreview
					{...context}
					side="after"
					value={selected}
					diff={diff.after}
				/>
			</div>
		</>
	);
}
