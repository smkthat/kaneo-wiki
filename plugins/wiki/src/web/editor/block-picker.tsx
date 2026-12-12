import {
	autoUpdate,
	computePosition,
	flip,
	offset,
	shift,
	size,
} from "@floating-ui/dom";
import { Button } from "@kaneo/plugin-sdk/ui";
import type { Editor } from "@tiptap/core";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import {
	ArrowDown,
	ArrowUp,
	AtSign,
	AudioLines,
	Braces,
	ChevronRight,
	CircleCheck,
	Copy,
	File,
	FileText,
	Folder,
	GripVertical,
	Heading2,
	Heading3,
	Heading4,
	Heading5,
	Heading6,
	Image,
	Info,
	List,
	ListOrdered,
	ListTodo,
	type LucideIcon,
	Minus,
	Paperclip,
	Plus,
	Quote,
	Radical,
	Smile,
	Table2,
	Text,
	Trash2,
	User,
	Video,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
	activeBlockPosition,
	actOnBlock,
	insertionQuery,
} from "./block-commands.js";
import { openEntityPicker } from "./entities/index.js";
import type { PanelName } from "./format-panel.js";
import { openMediaPicker } from "./media/index.js";

type Choice = { title: string; icon: LucideIcon; run: () => void };
type Menu = "insert" | "block";
type Props = { editor: Editor; panel: (name: PanelName) => void };

export function showBlocks(editor: Editor, menu: Menu = "insert") {
	editor.view.focus();
	editor.view.dom.dispatchEvent(
		new CustomEvent("wiki-blocks", { detail: menu }),
	);
}

function choices({ editor: e, panel }: Props, mode: Menu): Choice[] {
	const block = activeBlockPosition(e.state);
	const chain = () => e.chain().focus();
	if (mode === "block")
		return [
			{
				title: "Insert below",
				icon: Plus,
				run: () => {
					if (actOnBlock(e, block, "below")) showBlocks(e);
				},
			},
			{
				title: "Move up",
				icon: ArrowUp,
				run: () => actOnBlock(e, block, "up"),
			},
			{
				title: "Move down",
				icon: ArrowDown,
				run: () => actOnBlock(e, block, "down"),
			},
			{
				title: "Duplicate",
				icon: Copy,
				run: () => actOnBlock(e, block, "duplicate"),
			},
			{
				title: "Delete block",
				icon: Trash2,
				run: () => actOnBlock(e, block, "delete"),
			},
			{ title: "Turn into…", icon: ChevronRight, run: () => showBlocks(e) },
		];
	return [
		{
			title: "Text",
			icon: Text,
			run: () => chain().clearNodes().setParagraph().run(),
		},
		...([2, 3, 4, 5, 6] as const).map((level, i) => ({
			title: `Heading ${level}`,
			icon: [Heading2, Heading3, Heading4, Heading5, Heading6][i],
			run: () => chain().setHeading({ level }).run(),
		})),
		{
			title: "Bulleted list",
			icon: List,
			run: () => chain().toggleBulletList().run(),
		},
		{
			title: "Numbered list",
			icon: ListOrdered,
			run: () => chain().toggleOrderedList().run(),
		},
		{
			title: "Task list",
			icon: ListTodo,
			run: () => chain().toggleTaskList().run(),
		},
		{
			title: "Quote",
			icon: Quote,
			run: () => chain().toggleBlockquote().run(),
		},
		{
			title: "Callout",
			icon: Info,
			run: () => chain().toggleWrap("wikiCallout").run(),
		},
		{
			title: "Toggle section",
			icon: ChevronRight,
			run: () =>
				e.isActive("details")
					? chain().unsetDetails().run()
					: chain().setDetails().run(),
		},
		{
			title: "Divider",
			icon: Minus,
			run: () => chain().setHorizontalRule().run(),
		},
		{
			title: "Code block",
			icon: Braces,
			run: () => chain().toggleCodeBlock().run(),
		},
		{
			title: "Table",
			icon: Table2,
			run: () =>
				chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
		},
		...(["task", "page", "project", "user"] as const).map((kind, i) => ({
			title: `${kind[0].toUpperCase() + kind.slice(1)} card`,
			icon: [CircleCheck, FileText, Folder, User][i],
			run: () => openEntityPicker(e, kind, "card"),
		})),
		{
			title: "Mention",
			icon: AtSign,
			run: () => openEntityPicker(e, undefined, "mention"),
		},
		{ title: "Emoji", icon: Smile, run: () => panel("Emoji") },
		{ title: "Inline math", icon: Radical, run: () => panel("Inline math") },
		{ title: "Math block", icon: Radical, run: () => panel("Math block") },
		...(
			["image", "audio", "video", "youtube", "twitch", "embed", "file"] as const
		).map((type, i) => ({
			title: [
				"Image",
				"Audio",
				"Video",
				"YouTube",
				"Twitch",
				"Embed",
				"Upload file",
			][i],
			icon: [Image, AudioLines, Video, Video, Video, File, Paperclip][i],
			run: () => openMediaPicker(e, type),
		})),
	];
}

function caretRect(editor: Editor) {
	const { left, top, bottom } = editor.view.coordsAtPos(
		editor.state.selection.from,
	);
	return new DOMRect(left, top, 1, bottom - top);
}

export function BlockPicker(props: Props) {
	const { editor } = props;
	const id = useId();
	const list = useRef<HTMLDivElement>(null);
	const hover = useRef(-1);
	const [manual, setManual] = useState<Menu>();
	const [dismissed, dismiss] = useState<number>();
	const [index, select] = useState(0);
	const query = useEditorState({
		editor,
		selector: ({ editor }) => insertionQuery(editor.state),
	});
	const open =
		manual !== undefined || (query !== null && query.from !== dismissed);
	const filter = query?.query.trim().toLowerCase() ?? "";
	const items = open
		? choices(props, manual ?? "insert").filter((item) =>
				item.title.toLowerCase().includes(filter),
			)
		: [];
	const current = Math.min(index, items.length - 1);
	function close() {
		setManual(undefined);
		dismiss(query?.from);
		select(0);
	}
	function choose(item: Choice) {
		close();
		if (query) editor.commands.deleteRange({ from: query.from, to: query.to });
		item.run();
	}
	useEffect(() => {
		const surface = editor.view.dom;
		function show(event: Event) {
			setManual((event as CustomEvent<Menu>).detail);
			dismiss(undefined);
			select(0);
		}
		surface.addEventListener("wiki-blocks", show);
		return () => surface.removeEventListener("wiki-blocks", show);
	}, [editor]);
	useEffect(() => {
		if (!query) dismiss(undefined);
		else setManual(undefined);
		select(0);
	}, [query]);
	useLayoutEffect(() => {
		const el = list.current;
		if (!el || !open) return;
		const anchor = {
			getBoundingClientRect: () => caretRect(editor),
			contextElement: editor.view.dom,
		};
		const reposition = () =>
			void computePosition(anchor, el, {
				placement: "bottom-start",
				strategy: "fixed",
				middleware: [
					offset(5),
					flip(),
					shift({ padding: 8 }),
					size({
						padding: 8,
						apply({ availableHeight }) {
							el.style.maxHeight = `${Math.min(320, availableHeight)}px`;
						},
					}),
				],
			}).then(({ x, y }) => {
				el.style.left = `${x}px`;
				el.style.top = `${y}px`;
			});
		return autoUpdate(anchor, el, reposition, {
			elementResize: typeof ResizeObserver !== "undefined",
		});
	}, [open, editor]);
	useEffect(() => {
		if (!open) return;
		const el = editor.view.dom;
		function outside(event: Event) {
			if (event.target instanceof Node && !list.current?.contains(event.target))
				close();
		}
		function key(event: KeyboardEvent) {
			if (event.isComposing) return;
			if (event.key === "Escape") close();
			else if (items.length && ["ArrowDown", "ArrowUp"].includes(event.key))
				select(
					(current + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
						items.length,
				);
			else if (items.length && event.key === "Enter") choose(items[current]);
			else {
				if (manual || event.key === "Tab") close();
				return;
			}
			event.preventDefault();
			event.stopImmediatePropagation();
		}
		el.addEventListener("keydown", key, true);
		el.ownerDocument.addEventListener("pointerdown", outside, true);
		el.setAttribute("aria-controls", id);
		if (current >= 0) {
			const activeId = `${id}-${current}`;
			el.setAttribute("aria-activedescendant", activeId);
			el.ownerDocument
				.getElementById(activeId)
				?.scrollIntoView?.({ block: "nearest" });
		}
		return () => {
			el.removeEventListener("keydown", key, true);
			el.ownerDocument.removeEventListener("pointerdown", outside, true);
			el.removeAttribute("aria-controls");
			el.removeAttribute("aria-activedescendant");
		};
	});
	return (
		<>
			<DragHandle
				editor={editor}
				className="wiki-block-handle"
				onNodeChange={({ pos }) => {
					hover.current = pos;
				}}
			>
				<Button
					type="button"
					size="icon-xs"
					variant="ghost"
					title="Insert below"
					aria-label="Insert below"
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => {
						if (actOnBlock(editor, hover.current, "below")) showBlocks(editor);
					}}
				>
					<Plus size={14} />
				</Button>
				<Button
					type="button"
					size="icon-xs"
					variant="ghost"
					title="Drag or open block actions"
					aria-label="Block actions"
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => {
						const pos = hover.current;
						const { doc, tr } = editor.state;
						if (pos < 0 || pos >= doc.content.size) return;
						const node = doc.nodeAt(pos);
						editor.view.dispatch(
							tr.setSelection(
								node?.isAtom
									? NodeSelection.create(doc, pos)
									: Selection.near(doc.resolve(pos)),
							),
						);
						showBlocks(editor, "block");
					}}
				>
					<GripVertical size={15} />
				</Button>
			</DragHandle>
			{open &&
				createPortal(
					<div
						id={id}
						role="listbox"
						aria-label={manual === "block" ? "Block actions" : "Insert block"}
						className="wiki-block-list"
						ref={list}
					>
						{!items.length && <span>No matching blocks</span>}
						{items.map(({ title, icon: Icon }, i) => (
							<button
								type="button"
								role="option"
								tabIndex={-1}
								aria-selected={current === i}
								id={`${id}-${i}`}
								key={title}
								onMouseDown={(event) => event.preventDefault()}
								onPointerMove={() => select(i)}
								onClick={() => choose(items[i])}
							>
								<Icon size={15} />
								{title}
							</button>
						))}
					</div>,
					editor.view.dom.ownerDocument.body,
				)}
		</>
	);
}
