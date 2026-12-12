import { Tabs } from "@base-ui/react/tabs";
import { Button, Textarea } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorContent, useEditor } from "@tiptap/react";
import { CodeXml, Info, PenLine } from "lucide-react";
import {
	type MouseEvent,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	createWikiExtensions,
	requiresMarkdownSource,
	wikiAssetPath,
} from "./markdown.js";
import { WikiEditorToolbar } from "./wiki-editor-toolbar.js";
import "./wiki-editor.css";

type WikiEditorProps = {
	value: string;
	onChange?: (value: string) => void;
	onAssetClick?: (path: string) => void;
	editable: boolean;
};

function VisualEditor({
	value,
	onChange,
	onAssetClick,
	editable,
}: WikiEditorProps) {
	const toolsHintId = useId();
	const original = useRef<
		{ markdown: string; doc: ProseMirrorNode } | undefined
	>(undefined);
	const emitted = useRef(value);
	const t = useT();
	const placeholder = t("editorPlaceholder");
	const extensions = useMemo(
		() => createWikiExtensions(placeholder),
		[placeholder],
	);
	const editor = useEditor({
		extensions,
		content: value,
		contentType: "markdown",
		editable,
		immediatelyRender: false,
		editorProps: {
			attributes: {
				class: "wiki-editor-content",
				role: editable ? "textbox" : "document",
				...(editable
					? {
							"aria-multiline": "true",
							"aria-describedby": toolsHintId,
							"aria-keyshortcuts": "Alt+F10",
						}
					: {}),
				"aria-label": t("editorContent"),
			},
			handleDOMEvents: {
				paste(view, event) {
					if (!view.editable) return false;
					// Paste text to avoid requests to remote resources embedded in clipboard HTML.
					event.preventDefault();
					const text = event.clipboardData?.getData("text/plain");
					if (text) view.pasteText(text);
					return true;
				},
				drop(view, event) {
					if (!view.editable || view.dragging) return false;
					event.preventDefault();
					return true;
				},
			},
		},
		onUpdate: ({ editor }) => {
			if (!editor.isEditable) return;
			const markdown = original.current?.doc.eq(editor.state.doc)
				? original.current.markdown
				: editor.getMarkdown();
			if (markdown === emitted.current) return;
			emitted.current = markdown;
			onChange?.(markdown);
		},
	});

	useLayoutEffect(() => {
		if (editor)
			original.current = { markdown: emitted.current, doc: editor.state.doc };
	}, [editor]);

	useEffect(() => {
		editor?.setEditable(editable, false);
	}, [editor, editable]);

	useEffect(() => {
		if (!editor || value === emitted.current) return;
		editor.commands.setContent(value, {
			contentType: "markdown",
			emitUpdate: false,
		});
		original.current = { markdown: value, doc: editor.state.doc };
		emitted.current = value;
	}, [editor, value]);

	function openAsset(event: MouseEvent<HTMLDivElement>) {
		if (!onAssetClick || !(event.target instanceof Element)) return;
		const href = event.target.closest("a[href]")?.getAttribute("href");
		const path = href && wikiAssetPath(href);
		if (!path) return;
		event.preventDefault();
		onAssetClick(path);
	}

	return (
		<>
			{editable && (
				<span className="sr-only" id={toolsHintId}>
					{t("editorToolbarShortcut")}
				</span>
			)}
			{editable && editor && <WikiEditorToolbar editor={editor} />}
			<EditorContent
				className="kaneo-tiptap-content wiki-editor-prose"
				editor={editor}
				onClickCapture={openAsset}
			/>
		</>
	);
}

export function WikiEditor(props: WikiEditorProps) {
	const { value, onChange, editable } = props;
	const t = useT();
	const sourceOnly = useMemo(() => requiresMarkdownSource(value), [value]);
	const [showSource, setShowSource] = useState(sourceOnly);
	const descriptionId = useId();
	const source = showSource || sourceOnly;
	const notice = sourceOnly && (
		<p className="wiki-editor-notice" id={descriptionId}>
			<Info size={14} aria-hidden="true" />
			{t("editorSourceOnly")}
		</p>
	);

	if (!editable) {
		return (
			<div className="wiki-editor">
				{notice}
				{sourceOnly ? (
					<pre className="wiki-editor-source-readonly">{value}</pre>
				) : (
					<VisualEditor {...props} />
				)}
			</div>
		);
	}

	return (
		<Tabs.Root
			className="wiki-editor wiki-editor-editable"
			value={source ? "source" : "visual"}
			onValueChange={(mode) => setShowSource(mode === "source")}
		>
			<Tabs.List className="wiki-editor-modes" aria-label={t("editorMode")}>
				<Tabs.Tab
					value="visual"
					disabled={sourceOnly}
					render={<Button size="sm" variant="ghost" />}
				>
					<PenLine size={14} aria-hidden="true" />
					{t("editorVisual")}
				</Tabs.Tab>
				<Tabs.Tab value="source" render={<Button size="sm" variant="ghost" />}>
					<CodeXml size={14} aria-hidden="true" />
					{t("editorSource")}
				</Tabs.Tab>
			</Tabs.List>
			{notice}
			<Tabs.Panel value="visual" className="wiki-editor-panel">
				{!source && <VisualEditor {...props} />}
			</Tabs.Panel>
			<Tabs.Panel value="source" className="wiki-editor-panel">
				<Textarea
					aria-label={t("editorSource")}
					aria-describedby={sourceOnly ? descriptionId : undefined}
					className="wiki-editor-source"
					spellCheck={false}
					onChange={(event) => {
						setShowSource(true);
						onChange?.(event.target.value);
					}}
					value={value}
				/>
			</Tabs.Panel>
		</Tabs.Root>
	);
}
