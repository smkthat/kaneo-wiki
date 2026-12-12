import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Separator } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
	BetweenHorizontalEnd,
	BetweenHorizontalStart,
	BetweenVerticalEnd,
	BetweenVerticalStart,
	Bold,
	Braces,
	Code,
	Columns3,
	Grid2x2X,
	Heading2,
	Heading3,
	Heading4,
	Heading5,
	Heading6,
	Italic,
	List,
	ListOrdered,
	ListTodo,
	type LucideIcon,
	Quote,
	Rows3,
	Table2,
} from "lucide-react";
import {
	Fragment,
	type KeyboardEvent as ReactKeyboardEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

type FormatAction = {
	title: string;
	icon: LucideIcon;
	mark?: string;
	attrs?: { level: number };
	run: (editor: Editor) => boolean;
};

const blocks: FormatAction[] = [
	...(
		[
			{ level: 2, title: "editorHeadingTwo", icon: Heading2 },
			{ level: 3, title: "editorHeadingThree", icon: Heading3 },
			{ level: 4, title: "editorHeadingFour", icon: Heading4 },
			{ level: 5, title: "editorHeadingFive", icon: Heading5 },
			{ level: 6, title: "editorHeadingSix", icon: Heading6 },
		] as const
	).map(({ level, title, icon }) => ({
		title,
		icon,
		mark: "heading",
		attrs: { level },
		run: (editor: Editor) =>
			editor.chain().focus().toggleHeading({ level }).run(),
	})),
	{
		title: "editorBulletList",
		icon: List,
		mark: "bulletList",
		run: (editor) => editor.chain().focus().toggleBulletList().run(),
	},
	{
		title: "editorTaskList",
		icon: ListTodo,
		mark: "taskList",
		run: (editor) => editor.chain().focus().toggleTaskList().run(),
	},
	{
		title: "editorOrderedList",
		icon: ListOrdered,
		mark: "orderedList",
		run: (editor) => editor.chain().focus().toggleOrderedList().run(),
	},
	{
		title: "editorQuote",
		icon: Quote,
		mark: "blockquote",
		run: (editor) => editor.chain().focus().toggleBlockquote().run(),
	},
	{
		title: "editorCodeBlock",
		icon: Braces,
		mark: "codeBlock",
		run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
	},
	{
		title: "editorInsertTable",
		icon: Table2,
		run: (editor) =>
			editor
				.chain()
				.focus()
				.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
				.run(),
	},
];

const marks: FormatAction[] = [
	{
		title: "editorBold",
		icon: Bold,
		mark: "bold",
		run: (editor) => editor.chain().focus().toggleBold().run(),
	},
	{
		title: "editorItalic",
		icon: Italic,
		mark: "italic",
		run: (editor) => editor.chain().focus().toggleItalic().run(),
	},
	{
		title: "editorCode",
		icon: Code,
		mark: "code",
		run: (editor) => editor.chain().focus().toggleCode().run(),
	},
];

const tableActions = [
	{ command: "addColumnBefore", icon: BetweenVerticalStart },
	{ command: "addColumnAfter", icon: BetweenVerticalEnd },
	{
		command: "deleteColumn",
		icon: Columns3,
		destructive: true,
		separator: true,
	},
	{ command: "addRowBefore", icon: BetweenHorizontalStart },
	{ command: "addRowAfter", icon: BetweenHorizontalEnd },
	{ command: "deleteRow", icon: Rows3, destructive: true, separator: true },
	{ command: "deleteTable", icon: Grid2x2X, destructive: true },
] as const;

const formatActions = [...blocks, ...marks];

const showTableTools = ({
	editor,
	element,
	from,
	to,
}: {
	editor: Editor;
	element: HTMLElement;
	from: number;
	to: number;
}) =>
	!editor.isDestroyed &&
	editor.isEditable &&
	(editor.view.hasFocus() ||
		element.contains(element.ownerDocument.activeElement)) &&
	from === to &&
	editor.isActive("table");

function ToolButton({
	icon: Icon,
	label,
	active,
	destructive,
	onClick,
}: {
	icon: LucideIcon;
	label: string;
	active?: boolean;
	destructive?: boolean;
	onClick: () => void;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<Toolbar.Button
						render={<Button type="button" variant="ghost" size="xs" />}
					/>
				}
				className="kaneo-tiptap-bubble-btn wiki-editor-tool"
				aria-label={label}
				aria-pressed={active}
				data-destructive={destructive || undefined}
				onMouseDown={(event) => event.preventDefault()}
				onClick={onClick}
			>
				<Icon size={14} aria-hidden="true" />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner
					side="top"
					sideOffset={4}
					className="wiki-editor-tooltip-positioner"
				>
					<Tooltip.Popup className="wiki-editor-tooltip">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

export function WikiEditorToolbar({ editor }: { editor: Editor }) {
	const t = useT();
	const active = useEditorState({
		editor,
		selector: ({ editor }) =>
			formatActions.map(({ mark, attrs }) =>
				mark ? editor.isActive(mark, attrs) : undefined,
			),
	});

	const toolbarRef = useRef<HTMLDivElement>(null);
	const tableMenuRef = useRef<HTMLDivElement>(null);
	const [tableVisible, setTableVisible] = useState(false);
	const focusTableOnShow = useRef(false);
	const menuParent = useCallback(
		() =>
			editor.view.dom.closest<HTMLElement>(".wiki-editor") ??
			editor.view.dom.ownerDocument.body,
		[editor],
	);
	const selectedCell = useCallback(() => {
		const { node } = editor.view.domAtPos(editor.state.selection.from);
		const element = node instanceof Element ? node : node.parentElement;
		return element?.closest<HTMLElement>("td, th") ?? null;
	}, [editor]);
	const tableOptions = useMemo(
		() => ({
			placement: "top-start" as const,
			shift: { boundary: menuParent(), padding: 2 },
			offset: 4,
			onShow: () => setTableVisible(true),
			onHide: () => setTableVisible(false),
		}),
		[menuParent],
	);
	useLayoutEffect(() => {
		if (!tableVisible) return;
		editor.commands.setMeta("wiki-table-bubble", "updatePosition");
		if (!focusTableOnShow.current) return;
		const frame = requestAnimationFrame(() => {
			focusTableOnShow.current = false;
			tableMenuRef.current?.querySelector("button")?.focus();
		});
		return () => cancelAnimationFrame(frame);
	}, [editor, tableVisible]);

	useEffect(() => {
		const surface = editor.view.dom;
		function focusTools(event: KeyboardEvent) {
			if (!event.altKey || event.key !== "F10") return;
			event.preventDefault();
			const inTable = editor.isActive("table") && editor.state.selection.empty;
			if (
				inTable &&
				!tableMenuRef.current?.querySelector("button")?.isConnected
			) {
				focusTableOnShow.current = true;
				editor.commands.setMeta("wiki-table-bubble", "show");
				return;
			}
			const tools = inTable ? tableMenuRef.current : toolbarRef.current;
			requestAnimationFrame(() => {
				if (!tools?.isConnected) return;
				(
					tools.querySelector<HTMLButtonElement>('button[tabindex="0"]') ??
					tools.querySelector("button")
				)?.focus();
			});
		}
		surface.addEventListener("keydown", focusTools);
		return () => surface.removeEventListener("keydown", focusTools);
	}, [editor]);

	function returnToEditor(event: ReactKeyboardEvent) {
		if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
		// Base UI tooltips consume Escape while the event bubbles through the button.
		event.preventDefault();
		event.stopPropagation();
		editor.view.focus();
	}

	return (
		<Tooltip.Provider>
			<Toolbar.Root
				ref={toolbarRef}
				onKeyDownCapture={returnToEditor}
				className="wiki-editor-toolbar"
				aria-label={t("editorFormatting")}
			>
				{formatActions.map((action, index) => (
					<Fragment key={action.title}>
						{index === blocks.length && (
							<Separator
								orientation="vertical"
								className="kaneo-tiptap-bubble-separator"
							/>
						)}
						<ToolButton
							icon={action.icon}
							label={t(action.title)}
							active={active[index]}
							onClick={() => action.run(editor)}
						/>
					</Fragment>
				))}
			</Toolbar.Root>
			<BubbleMenu
				ref={tableMenuRef}
				appendTo={menuParent}
				getReferencedVirtualElement={selectedCell}
				editor={editor}
				pluginKey="wiki-table-bubble"
				className="kaneo-tiptap-bubble wiki-table-bubble"
				shouldShow={showTableTools}
				options={tableOptions}
			>
				{tableVisible && (
					<Toolbar.Root
						aria-label={t("editorTableLabel")}
						className="wiki-editor-table-tools"
						onKeyDownCapture={returnToEditor}
					>
						{tableActions.map((action) => (
							<Fragment key={action.command}>
								<ToolButton
									icon={action.icon}
									label={t(action.command)}
									destructive={"destructive" in action}
									onClick={() => editor.chain().focus()[action.command]().run()}
								/>
								{"separator" in action && (
									<Separator
										orientation="vertical"
										className="kaneo-tiptap-bubble-separator"
									/>
								)}
							</Fragment>
						))}
					</Toolbar.Root>
				)}
			</BubbleMenu>
		</Tooltip.Provider>
	);
}
