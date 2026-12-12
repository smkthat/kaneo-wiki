import { Button, Input } from "@kaneo/plugin-sdk/ui";
import type { Editor } from "@tiptap/core";
import { FindAndReplacePluginKey } from "@tiptap/extension-find-and-replace";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import {
	AlignCenter,
	AlignJustify,
	AlignLeft,
	AlignRight,
	ArrowDown,
	ArrowUp,
	CaseSensitive,
	Pilcrow,
	Regex,
	RemoveFormatting,
	Subscript,
	Superscript,
	WholeWord,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { localEmoji } from "./rich-extensions.js";
import { isSafeWikiHref } from "./wiki-href.js";

export type PanelName =
	| "Link"
	| "Style"
	| "Emoji"
	| "Find"
	| "Inline math"
	| "Math block"
	| "Ruby text";
type Props = {
	editor: Editor;
	name: PanelName;
	panel: (name?: PanelName) => void;
};
type Tools = { editor: Editor; close: () => void };

function Toggle({
	active,
	label,
	run,
	children,
}: {
	active?: boolean;
	label: string;
	run: () => void;
	children: ReactNode;
}) {
	return (
		<Button
			size="icon-xs"
			type="button"
			aria-label={label}
			title={label}
			variant="ghost"
			aria-pressed={active}
			onMouseDown={(e) => e.preventDefault()}
			onClick={run}
		>
			{children}
		</Button>
	);
}

const tones = [
	"#dc2626",
	"#d97706",
	"#16a34a",
	"#0d9488",
	"#2563eb",
	"#7c3aed",
	"#db2777",
];
function StyleTools({ editor: e, panel }: Props) {
	useEditorState({
		editor: e,
		selector: ({ transactionNumber }) => transactionNumber,
	});
	const style = e.getAttributes("textStyle");
	const chain = () => e.chain().focus();
	return (
		<>
			{(["left", "center", "right", "justify"] as const).map((value, index) => {
				const Icon = [AlignLeft, AlignCenter, AlignRight, AlignJustify][index];
				return (
					<Toggle
						key={value}
						label={`Align ${value}`}
						active={e.isActive({ textAlign: value })}
						run={() => chain().setTextAlign(value).run()}
					>
						<Icon size={15} />
					</Toggle>
				);
			})}
			<select
				aria-label="Font"
				value={style.fontFamily ?? ""}
				onChange={(event) =>
					event.target.value
						? chain().setFontFamily(event.target.value).run()
						: chain().unsetFontFamily().run()
				}
			>
				<option value="">Default font</option>
				{["sans-serif", "serif", "monospace", "Georgia", "Verdana"].map(
					(font) => (
						<option key={font}>{font}</option>
					),
				)}
			</select>
			<select
				aria-label="Font size"
				value={style.fontSize ?? ""}
				onChange={(event) =>
					event.target.value
						? chain().setFontSize(event.target.value).run()
						: chain().unsetFontSize().run()
				}
			>
				<option value="">Size</option>
				{[10, 12, 14, 16, 18, 20, 24, 30, 36, 48, 64].map((size) => (
					<option key={size}>{`${size}px`}</option>
				))}
			</select>
			<select
				aria-label="Line height"
				value={style.lineHeight ?? ""}
				onChange={(event) =>
					event.target.value
						? chain().setLineHeight(event.target.value).run()
						: chain().unsetLineHeight().run()
				}
			>
				<option value="">Spacing</option>
				{[1, 1.25, 1.5, 1.75, 2, 2.5].map((height) => (
					<option key={height}>{height}</option>
				))}
			</select>
			<Toggle
				label="Subscript"
				active={e.isActive("subscript")}
				run={() => chain().toggleSubscript().run()}
			>
				<Subscript size={15} />
			</Toggle>
			<Toggle
				label="Superscript"
				active={e.isActive("superscript")}
				run={() => chain().toggleSuperscript().run()}
			>
				<Superscript size={15} />
			</Toggle>
			<Button
				type="button"
				size="xs"
				variant="ghost"
				onClick={() => panel("Ruby text")}
			>
				Ruby text
			</Button>
			<Toggle
				label="Show invisible characters"
				active={e.storage.invisibleCharacters.visibility()}
				run={() => chain().toggleInvisibleCharacters().run()}
			>
				<Pilcrow size={15} />
			</Toggle>
			<Toggle
				label="Clear formatting"
				run={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}
			>
				<RemoveFormatting size={15} />
			</Toggle>
			{(["Text", "Highlight", "Background"] as const).map((kind) => (
				<div key={kind} className="wiki-colors">
					{kind}
					{[null, ...tones].map((tone) => {
						const color = tone && (kind === "Text" ? tone : `${tone}40`);
						const label = `${kind} ${color ?? "default"}`;
						return (
							<button
								key={label}
								type="button"
								aria-label={label}
								title={label}
								style={{ backgroundColor: color ?? "transparent" }}
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => {
									if (kind === "Text")
										color
											? chain().setColor(color).run()
											: chain().unsetColor().run();
									if (kind === "Highlight")
										color
											? chain().setHighlight({ color }).run()
											: chain().unsetHighlight().run();
									if (kind === "Background")
										color
											? chain().setBackgroundColor(color).run()
											: chain().unsetBackgroundColor().run();
								}}
							>
								{!color && <X size={12} />}
							</button>
						);
					})}
				</div>
			))}
		</>
	);
}

function FindTools({ editor }: Tools) {
	const state = useEditorState({
		editor,
		selector: ({ editor }) => {
			const result = FindAndReplacePluginKey.getState(editor.state);
			if (!result) return null;
			const { currentIndex, results, wholeWord, caseSensitive, useRegex } =
				result;
			return {
				index: currentIndex === null ? 0 : currentIndex + 1,
				count: results.length,
				wholeWord,
				caseSensitive,
				useRegex,
			};
		},
	});
	useEffect(
		() => () => {
			if (!editor.isDestroyed) editor.commands.clearSearch();
		},
		[editor],
	);
	if (!state) return null;
	return (
		<>
			<Input
				type="search"
				aria-label="Find text"
				placeholder="Find"
				onChange={(event) => editor.commands.setSearchTerm(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== "Enter") return;
					event.preventDefault();
					if (event.shiftKey) editor.commands.goToPreviousResult();
					else editor.commands.goToNextResult();
				}}
			/>
			<output>
				{state.index} / {state.count}
			</output>
			<Toggle
				label="Previous match"
				run={() => editor.commands.goToPreviousResult()}
			>
				<ArrowUp size={15} />
			</Toggle>
			<Toggle label="Next match" run={() => editor.commands.goToNextResult()}>
				<ArrowDown size={15} />
			</Toggle>
			<Toggle
				label="Match case"
				active={state.caseSensitive}
				run={() => editor.commands.setCaseSensitive(!state.caseSensitive)}
			>
				<CaseSensitive size={16} />
			</Toggle>
			<Toggle
				label="Whole words"
				active={state.wholeWord}
				run={() => editor.commands.setWholeWord(!state.wholeWord)}
			>
				<WholeWord size={16} />
			</Toggle>
			<Toggle
				label="Regular expression"
				active={state.useRegex}
				run={() => editor.commands.setUseRegex(!state.useRegex)}
			>
				<Regex size={15} />
			</Toggle>
			<Input
				aria-label="Replacement"
				placeholder="Replace with"
				onChange={(event) => editor.commands.setReplaceTerm(event.target.value)}
			/>
			<Button
				size="xs"
				type="button"
				variant="outline"
				disabled={!state.count}
				onClick={() => editor.commands.replace()}
			>
				Replace
			</Button>
			<Button
				size="xs"
				type="button"
				variant="outline"
				disabled={!state.count}
				onClick={() => editor.commands.replaceAll()}
			>
				Replace all
			</Button>
		</>
	);
}

function EmojiTools({ editor, close }: Tools) {
	const [query, filter] = useState("");
	const items = localEmoji.filter(
		(item) =>
			item.name.includes(query.toLowerCase()) ||
			item.shortcodes.some((code) => code.includes(query.toLowerCase())),
	);
	return (
		<>
			<Input
				type="search"
				aria-label="Search emoji"
				placeholder="Search emoji"
				onChange={(event) => filter(event.target.value)}
			/>
			<div className="wiki-emoji">
				{!items.length && <span>No matches</span>}
				{items.slice(0, 120).map((item) => (
					<button
						type="button"
						key={item.name}
						title={item.name}
						aria-label={item.name}
						onClick={() => {
							editor
								.chain()
								.focus()
								.setEmoji(item.shortcodes[0] ?? item.name)
								.run();
							close();
						}}
					>
						{item.emoji}
					</button>
				))}
			</div>
		</>
	);
}

function EditField({ editor: e, name, close }: { name: PanelName } & Tools) {
	const link = name === "Link";
	const ruby = name === "Ruby text";
	const inline = name === "Inline math";
	const kind = link
		? "link"
		: ruby
			? "rubyText"
			: inline
				? "inlineMath"
				: "blockMath";
	const key = link ? "href" : ruby ? "rt" : "latex";
	const [value, setValue] = useState<string>(e.getAttributes(kind)[key] ?? "");
	const { selection } = e.state;
	const editing =
		selection instanceof NodeSelection && selection.node.type.name === kind;
	const raw = value.trim();
	const valid =
		raw &&
		(!link || isSafeWikiHref(raw)) &&
		(!ruby || !selection.empty || e.isActive(kind));
	function apply() {
		if (!valid) return;
		const chain = e.chain().focus();
		if (link) {
			if (e.isActive("link") || !selection.empty)
				chain.extendMarkRange("link").setLink({ href: raw }).run();
			else
				chain
					.insertContent({
						type: "text",
						text: raw,
						marks: [{ type: "link", attrs: { href: raw } }],
					})
					.run();
		} else if (ruby)
			chain.extendMarkRange("rubyText").setRubyText({ rt: raw }).run();
		else if (editing) chain.updateAttributes(kind, { latex: raw }).run();
		else if (inline) chain.insertInlineMath({ latex: raw }).run();
		else chain.insertBlockMath({ latex: raw }).run();
		close();
	}
	return (
		<>
			<Input
				aria-label={name}
				placeholder={
					link
						? "Paste URL"
						: ruby
							? "Reading for selected text"
							: "LaTeX expression"
				}
				value={value}
				onChange={(event) => setValue(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) {
						event.preventDefault();
						apply();
					}
				}}
			/>
			{ruby && selection.empty && !e.isActive(kind) && (
				<span>Select text to annotate.</span>
			)}
			{link && raw && !valid && (
				<span role="alert">Use a web, email or relative URL.</span>
			)}
			<Button size="xs" type="button" disabled={!valid} onClick={apply}>
				Apply
			</Button>
			{(link || ruby) && e.isActive(kind) && (
				<Button
					size="xs"
					type="button"
					variant="ghost"
					onClick={() => {
						e.chain().focus().extendMarkRange(kind).unsetMark(kind).run();
						close();
					}}
				>
					Remove
				</Button>
			)}
		</>
	);
}

export function FormatPanel(props: Props) {
	const { name, editor, panel } = props;
	const row = useRef<HTMLFieldSetElement>(null);
	useEffect(() => {
		row.current?.querySelector("input")?.focus();
	}, []);
	function close() {
		panel();
		editor.commands.focus();
	}
	return (
		<fieldset
			ref={row}
			aria-label={name}
			className="wiki-tool-panel"
			onKeyDown={(event) => {
				if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					close();
				}
				if (event.key === "Enter" && event.target instanceof HTMLInputElement)
					event.preventDefault();
			}}
		>
			{name === "Style" ? (
				<StyleTools {...props} />
			) : name === "Find" ? (
				<FindTools editor={editor} close={close} />
			) : name === "Emoji" ? (
				<EmojiTools editor={editor} close={close} />
			) : (
				<EditField name={name} editor={editor} close={close} />
			)}
			<Toggle label="Close tools" run={close}>
				<X size={15} />
			</Toggle>
		</fieldset>
	);
}
