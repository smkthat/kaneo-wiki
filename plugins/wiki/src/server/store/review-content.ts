import { Editor } from "@tiptap/core";
import { type Change, ChangeSet } from "@tiptap/pm/changeset";
import type { Node, ResolvedPos } from "@tiptap/pm/model";
import type { WikiPage } from "../../contracts.js";
import { changedBlocks, tokens } from "../../domain/comparison.js";
import type { ReviewAnchor, ReviewSuggestion } from "../../review.js";
import {
	createWikiExtensions,
	serializeWikiMarkdown,
} from "../../web/editor/markdown.js";
import { inspectWikiSource } from "../../web/editor/markdown-codec.js";
import { conflict, invalid } from "./db.js";

let codec: Editor | undefined;
function editor() {
	codec ??= new Editor({
		element: null,
		extensions: createWikiExtensions(),
		content: { type: "doc", content: [{ type: "paragraph" }] },
	});
	return codec;
}
function documentOf(source: string) {
	try {
		return inspectWikiSource(editor(), source);
	} catch {
		throw invalid("Unsupported Wiki review document");
	}
}

export function validateProposals(base: string, contents: string[]) {
	const original = documentOf(base);
	if (contents.some((content) => original.eq(documentOf(content))))
		throw invalid("No changes to review");
}

function differences(before: Node, after: Node) {
	return ChangeSet.create(before, undefined, tokens).addSteps(
		after,
		[changedBlocks(before, after)],
		0,
	).changes;
}

// Map an unmodified span only. Two insertions at the same position conflict.
function shiftFor(changes: readonly Change[], from: number, to: number) {
	let shift = 0;
	for (const { fromA, toA, fromB, toB } of changes) {
		if (toA <= from && (fromA < from || from < to))
			shift += toB - fromB - (toA - fromA);
		else if (fromA < to || (from === to && fromA === to && toA === to))
			return null;
	}
	return shift;
}

function uniqueBlock(doc: Node, block: Node) {
	let matches = 0;
	doc.forEach((child) => {
		if (child.eq(block)) matches++;
	});
	return matches === 1;
}

function wordsAt(pos: ResolvedPos, to: number) {
	const start = pos.start();
	const text = pos.parent.textBetween(0, pos.parent.content.size, "", "\uFFFC");
	let left = pos.pos;
	let right = to;
	if (left === right) {
		while (left > start && /\s/.test(text[left - start - 1])) left--;
		while (right < pos.end() && /\s/.test(text[right - start])) right++;
	}
	while (left > start && !/\s/.test(text[left - start - 1])) left--;
	while (right < pos.end() && !/\s/.test(text[right - start])) right++;
	return { left, right };
}

// Empty slices compare equal at any cursor. Verify the surrounding words or
// the structural neighbours before applying a mapped edit to a newer head.
function sameTarget(
	base: Node,
	head: Node,
	from: number,
	to: number,
	delta: number,
) {
	const before = base.resolve(from);
	const after = head.resolve(from + delta);
	if (before.depth !== after.depth) return false;
	for (let depth = 1; depth <= before.depth; depth++) {
		if (!before.node(depth).sameMarkup(after.node(depth))) return false;
	}
	if (before.parent.isTextblock && to <= before.end()) {
		if (to + delta > after.end()) return false;
		const { left, right } = wordsAt(before, to);
		const mapped = wordsAt(after, to + delta);
		if (left + delta !== mapped.left || right + delta !== mapped.right)
			return false;
		const value = base.textBetween(left, right, "", "\uFFFC");
		if (value) {
			return (
				findQuote(base, head, { from: left, to: right, quote: value }) ===
					left + delta &&
				base.slice(left, right).eq(head.slice(left + delta, right + delta))
			);
		}
	}
	const neighbours = [base.childAfter(from), base.childBefore(to)];
	return neighbours.every(
		({ node, offset }) =>
			!node ||
			(head.nodeAt(offset + delta)?.eq(node) &&
				uniqueBlock(base, node) &&
				uniqueBlock(head, node)),
	);
}

type Proposal = Pick<ReviewSuggestion, "content" | "baseContent">;
export function mergeSuggestions(content: string, proposals: Proposal[]) {
	try {
		let head = documentOf(content);
		for (const proposal of proposals) {
			const next = documentOf(proposal.content);
			if (content !== proposal.baseContent) {
				const base = documentOf(proposal.baseContent);
				const start = base.content.findDiffStart(next.content);
				const end = base.content.findDiffEnd(next.content);
				if (start === null || !end || base.eq(head)) throw new Error();
				// The two diff scans may pass each other in repeated text.
				const overlap = Math.max(0, start - end.a, start - end.b);
				const to = end.a + overlap;
				const delta = shiftFor(differences(base, head), start, to);
				if (
					delta === null ||
					!base.slice(start, to).eq(head.slice(start + delta, to + delta)) ||
					!sameTarget(base, head, start, to, delta)
				)
					throw new Error();
				const change = next.slice(start, end.b + overlap);
				if (!base.replace(start, to, change).eq(next)) throw new Error();
				head = head.replace(start + delta, to + delta, change);
				content = serializeWikiMarkdown(editor(), head);
			} else {
				content = proposal.content;
				head = next;
			}
		}
		return content;
	} catch {
		throw conflict("The proposed changes conflict with the current document");
	}
}

function quote(doc: Node, from: number, to: number) {
	return doc
		.textBetween(from, to, "\n")
		.slice(0, 512)
		.replace(/[\uD800-\uDBFF]$/, "");
}

export function canonicalAnchor(content: string, anchor: ReviewAnchor) {
	const doc = documentOf(content);
	if (anchor.from >= anchor.to || anchor.to > doc.content.size)
		throw invalid("Invalid discussion range");
	return { ...anchor, quote: quote(doc, anchor.from, anchor.to) };
}

// Only fall back to a text search for complete, unique inline quotes, e.g.
// a moved paragraph. ProseMirror positions also count atom and block boundaries.
function uniqueMatch(doc: Node, value: string) {
	const positions: number[] = [];
	doc.descendants((node, pos) => {
		if (positions.length > 1) return false;
		if (!node.isTextblock) return;
		const text = node.textBetween(0, node.content.size, "", "\uFFFC");
		let start = text.indexOf(value);
		while (start >= 0 && positions.length < 2) {
			positions.push(pos + 1 + start);
			start = text.indexOf(value, start + 1);
		}
		return false;
	});
	return positions.length === 1 ? positions[0] : null;
}

function findQuote(
	before: Node,
	head: Node,
	{ from, to, quote: value }: Omit<ReviewAnchor, "revision">,
) {
	const match = uniqueMatch(head, value);
	if (match !== null && uniqueMatch(before, value) === from) return match;
	// A repeated word needs a unique context on both sides of the edit.
	const start = before.resolve(from);
	if (!start.parent.isTextblock || to > start.end()) return null;
	const left = Math.max(start.start(), from - 24);
	const context = before.textBetween(
		left,
		Math.min(start.end(), to + 24),
		"",
		"\uFFFC",
	);
	if (context === value || uniqueMatch(before, context) !== left) return null;
	const pos = uniqueMatch(head, context);
	return pos === null ? null : pos + from - left;
}

export function resolveAnchors(page: Pick<WikiPage, "content" | "revision">) {
	const history = new Map<number, { doc: Node; changes?: readonly Change[] }>();
	let head: Node | undefined;
	return (
		anchor: ReviewAnchor | null,
		source: string | null,
	): ReviewAnchor | null => {
		if (!anchor || source === null) return null;
		if (source === page.content) return { ...anchor, revision: page.revision };
		try {
			head ??= documentOf(page.content);
			let state = history.get(anchor.revision);
			if (!state) {
				const doc = documentOf(source);
				state = { doc };
				history.set(anchor.revision, state);
			}
			const { from, to, quote: value } = anchor;
			if (value && value.length === to - from && !value.includes("\n")) {
				const at = findQuote(state.doc, head, anchor);
				if (at !== null)
					return {
						revision: page.revision,
						from: at,
						to: at + value.length,
						quote: value,
					};
				return null;
			}
			state.changes ??= differences(state.doc, head);
			const delta = shiftFor(state.changes, from, to);
			if (
				delta === null ||
				!state.doc.slice(from, to).eq(head.slice(from + delta, to + delta))
			)
				return null;
			return {
				...anchor,
				revision: page.revision,
				from: from + delta,
				to: to + delta,
			};
		} catch {
			return null;
		}
	};
}
