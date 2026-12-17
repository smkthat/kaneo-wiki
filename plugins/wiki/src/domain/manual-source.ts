import {
	joinMergedSource,
	splitWikiSource,
	wikiPrefixForBody,
	type WikiSourceBoundary,
} from "./source-body.js";
import { mergeLabelPrefixes } from "./tags.js";

export function mergeManualSource(
	original: string,
	saved: string,
	edited: string,
	reviewed = false,
) {
	if (edited === original) return saved;
	if (saved === original || saved === edited) return edited;

	const base = splitWikiSource(original);
	const head = splitWikiSource(saved);
	const draft = splitWikiSource(edited);
	// Opaque legacy source can only be replaced as a whole after explicit review.
	if ([base, head, draft].some((part) => part.kind === "ambiguous"))
		return reviewed && base.kind === "ambiguous" && head.kind === "ambiguous"
			? edited
			: null;

	const body = draft.body === base.body ? head.body : draft.body;
	if (
		!reviewed &&
		draft.body !== base.body &&
		head.body !== base.body &&
		head.body !== draft.body
	)
		return null;

	return mergeSourceParts(base, head, draft, body, reviewed);
}

export function mergeSourceParts(
	base: WikiSourceBoundary,
	head: WikiSourceBoundary,
	draft: WikiSourceBoundary,
	body: string,
	reviewed = false,
) {
	let prefix = draft.prefix;
	if (draft.prefix === wikiPrefixForBody(base.prefix, draft.body))
		prefix = head.prefix;
	else if (
		head.prefix !== wikiPrefixForBody(base.prefix, head.body) &&
		head.prefix !== draft.prefix
	) {
		try {
			prefix = mergeLabelPrefixes(
				base.prefix,
				head.prefix,
				draft.prefix,
				reviewed,
			);
		} catch {
			return null;
		}
	}
	return joinMergedSource(prefix, body);
}
