import { Mark, Node } from "@tiptap/core";

export const entityKinds = ["page", "task", "project", "user"] as const;
export type EntityKind = (typeof entityKinds)[number];

export const entityNames = {
	inline: "wikiEntityInline",
	mention: "wikiEntityMention",
	card: "wikiEntityCard",
	link: "wikiEntityLink",
} as const;

export type EntityDisplay = keyof typeof entityNames;
export type EntityReference = { kind: EntityKind; id: string };

export const entityKindLabels: Record<EntityKind, string> = {
	page: "Page",
	task: "Task",
	project: "Project",
	user: "User",
};

export function readEntity(
	value: Record<string, unknown>,
): EntityReference | null {
	const { kind, id } = value;
	const entityKind = entityKinds.find((candidate) => candidate === kind);
	return entityKind &&
		typeof id === "string" &&
		/^[a-zA-Z0-9_-]{1,256}$/.test(id)
		? { kind: entityKind, id }
		: null;
}

function readElement(element: HTMLElement) {
	return (
		readEntity({
			kind: element.getAttribute("data-kind"),
			id: element.getAttribute("data-id"),
		}) ?? false
	);
}

function entityAttributes() {
	return { kind: { default: null }, id: { default: null } };
}

function htmlAttributes(name: string, attrs: Record<string, unknown>) {
	const reference = readEntity(attrs);
	return reference
		? {
				"data-wiki-entity": name,
				"data-kind": reference.kind,
				"data-id": reference.id,
			}
		: {};
}

function referenceNode(display: Exclude<EntityDisplay, "link">) {
	const name = entityNames[display];
	const inline = display !== "card";
	const tag = inline ? "span" : "div";
	return Node.create({
		name,
		group: inline ? "inline" : "block",
		inline,
		atom: true,
		selectable: true,
		draggable: !inline,
		addAttributes: entityAttributes,
		parseHTML: () => [
			{ tag: `${tag}[data-wiki-entity="${name}"]`, getAttrs: readElement },
		],
		renderHTML: ({ node }) => [
			tag,
			htmlAttributes(name, node.attrs),
			"Unavailable reference",
		],
		renderText: ({ node }) => {
			const reference = readEntity(node.attrs);
			return reference
				? `${entityKindLabels[reference.kind]} reference`
				: "Unavailable reference";
		},
	});
}

export const EntityInline = referenceNode("inline");
export const EntityMention = referenceNode("mention");
export const EntityCard = referenceNode("card");

export const EntityLink = Mark.create({
	name: entityNames.link,
	inclusive: false,
	excludes: `${entityNames.link} link`,
	addAttributes: entityAttributes,
	parseHTML: () => [
		{
			tag: `span[data-wiki-entity="${entityNames.link}"]`,
			getAttrs: readElement,
		},
	],
	renderHTML: ({ mark }) => [
		"span",
		htmlAttributes(entityNames.link, mark.attrs),
		0,
	],
});

export function createEntitySchema() {
	return [EntityInline, EntityMention, EntityCard, EntityLink];
}
