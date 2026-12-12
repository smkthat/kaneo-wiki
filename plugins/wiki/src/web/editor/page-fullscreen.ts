import type { Editor } from "@tiptap/core";
import {
	type RefObject,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

// Keep the editor mounted in its original scroll container. Portals for menus,
// review and Kaneo task dialogs remain available outside the workspace.
export function usePageFullscreen(
	editor: Editor,
	toolbar: RefObject<HTMLElement | null>,
) {
	const [page, setPage] = useState<HTMLElement | null>(null);
	const [expanded, setExpanded] = useState(false);
	const anchor = useRef<{ pos: number; top: number } | null>(null);
	const toggle = useCallback(() => {
		const bar = toolbar.current;
		if (!page || !bar || editor.isDestroyed) return;
		// Track the visible line, which can be far from the caret after scrolling.
		if (page.scrollTop > 0) {
			const view = editor.view;
			const rect = view.dom.getBoundingClientRect();
			const top = bar.parentElement?.getBoundingClientRect().bottom ?? rect.top;
			const line =
				top > rect.top && top < rect.bottom
					? view.posAtCoords({ left: rect.left + rect.width / 2, top: top + 8 })
					: null;
			if (line)
				anchor.current = {
					pos: line.pos,
					top: view.coordsAtPos(line.pos).top - top,
				};
		}
		setExpanded((current) => !current);
	}, [editor, toolbar, page]);

	useLayoutEffect(() => {
		setPage(toolbar.current?.closest<HTMLElement>(".wiki-main") ?? null);
	}, [toolbar]);

	useLayoutEffect(() => {
		if (!page || !expanded) return;
		const doc = page.ownerDocument;
		const hidden: HTMLElement[] = [];
		// Exclude covered navigation from the tab order without touching body portals.
		for (
			let branch = page;
			branch.parentElement && branch.parentElement !== doc.body;
			branch = branch.parentElement
		) {
			for (const sibling of branch.parentElement.children) {
				if (
					sibling instanceof HTMLElement &&
					sibling !== branch &&
					!sibling.inert
				) {
					sibling.inert = true;
					hidden.push(sibling);
				}
			}
		}
		page.dataset.fullscreen = "";
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape" || event.isComposing || editor.isDestroyed)
				return;
			// ProseMirror prevents the native Escape action even without an open menu.
			// Nested pickers stop propagation or consume Escape on their own controls.
			if (event.defaultPrevented && event.target !== editor.view.dom) return;
			if (
				event.target !== doc.body &&
				event.target instanceof Node &&
				!page?.contains(event.target)
			)
				return;
			toggle();
		}
		doc.addEventListener("keydown", onKeyDown);
		return () => {
			doc.removeEventListener("keydown", onKeyDown);
			delete page.dataset.fullscreen;
			for (const element of hidden) element.inert = false;
		};
	}, [expanded, page, editor, toggle]);

	const wasExpanded = useRef(false);
	useLayoutEffect(() => {
		if (!page || wasExpanded.current === expanded || editor.isDestroyed) return;
		wasExpanded.current = expanded;
		const line = anchor.current;
		anchor.current = null;
		const bar = toolbar.current?.parentElement;
		if (bar && line && line.pos <= editor.state.doc.content.size) {
			page.scrollTop +=
				editor.view.coordsAtPos(line.pos).top -
				bar.getBoundingClientRect().bottom -
				line.top;
		}
		editor
			.chain()
			.setMeta("wiki-selection-bubble", "updatePosition")
			.setMeta("wiki-table-bubble", "updatePosition")
			.run();
	}, [expanded, page, editor, toolbar]);

	return page ? { expanded, toggle } : null;
}
