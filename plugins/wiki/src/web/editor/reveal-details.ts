// Use Tiptap's toggle so the disclosure controls and hidden content stay in sync.
export function revealDetails(item: HTMLElement, pane: Element) {
	let expanded = false;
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
			expanded = true;
		}
	}
	return expanded;
}
