import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@kaneo/plugin-sdk/ui";
import type { Editor, MarkViewProps, Range } from "@tiptap/core";
import {
	MarkViewContent,
	type NodeViewProps,
	NodeViewWrapper,
	ReactMarkView,
	ReactNodeViewRenderer,
} from "@tiptap/react";
import {
	ArrowUpRight,
	CalendarDays,
	CircleAlert,
	Ellipsis,
} from "lucide-react";
import { type ReactNode, useRef } from "react";
import { wikiHref } from "../../navigation.js";
import { entityMarkRange, switchEntityDisplay } from "./commands.js";
import { useEntityContext, useEntityRecord } from "./context.js";
import type { EntityRecord } from "./data.js";
import { entityGlyphs } from "./glyphs.js";
import { displayLabels } from "./picker.js";
import { EntityPickerExtension } from "./picker-state.js";
import {
	EntityCard,
	type EntityDisplay,
	EntityInline,
	EntityLink,
	EntityMention,
	type EntityReference,
	entityKindLabels,
	entityNames,
	readEntity,
} from "./schema.js";

type ResolvedEntity = ReturnType<typeof useEntityRecord>;
type EntityContext = NonNullable<ReturnType<typeof useEntityContext>>;
type EntityRender = (
	resolved: ResolvedEntity,
	context?: EntityContext,
) => ReactNode;

function ReferenceResolver({
	reference,
	children,
}: {
	reference: EntityReference | null;
	children: EntityRender;
}) {
	const context = useEntityContext();
	return context && reference ? (
		<ScopedReference reference={reference} context={context}>
			{children}
		</ScopedReference>
	) : (
		children({ item: null, loading: false })
	);
}

function ScopedReference({
	reference,
	context,
	children,
}: {
	reference: EntityReference;
	context: EntityContext;
	children: EntityRender;
}) {
	return children(useEntityRecord(context, reference), context);
}

function DisplayMenu({
	display,
	editor,
	reference,
	range,
}: {
	display: EntityDisplay;
	editor: Editor;
	reference: EntityReference;
	range: () => Range | undefined;
}) {
	return (
		<Menu.Root>
			<Menu.Trigger
				aria-label="Change reference display"
				className="wiki-entity-display-trigger"
				render={<Button size="icon-xs" type="button" variant="ghost" />}
				title="Change reference display"
			>
				<Ellipsis aria-hidden="true" size={14} />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner
					align="end"
					className="wiki-entity-positioner"
					sideOffset={4}
				>
					<Menu.Popup className="wiki-entity-menu">
						{Object.entries(displayLabels).map(([key, label]) => {
							const mode = key as EntityDisplay;
							return (
								<Menu.Item
									className="wiki-entity-menu-item"
									disabled={mode === display}
									key={mode}
									onClick={() => {
										const selected = range();
										if (
											selected &&
											switchEntityDisplay(
												editor,
												selected,
												reference,
												display,
												mode,
											)
										)
											editor.view.focus();
									}}
								>
									{label}
								</Menu.Item>
							);
						})}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function formatLabel(label: string) {
	const words = label.replaceAll(/[-_]+/g, " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatDate(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? null
		: new Intl.DateTimeFormat("en", {
				month: "short",
				day: "numeric",
				year: "numeric",
				timeZone: "UTC",
			}).format(date);
}

function Initials({ name }: { name: string }) {
	const initials = name
		.trim()
		.split(/\s+/)
		.slice(0, 2)
		.map((part) => Array.from(part)[0])
		.join("");
	return (
		<span aria-hidden="true" className="wiki-entity-initials">
			{initials.toUpperCase()}
		</span>
	);
}

function UserDetails({
	item,
	workspaceId,
	className,
	children,
}: {
	item: EntityRecord;
	workspaceId: string;
	className: string;
	children: ReactNode;
}) {
	return (
		<Popover.Root>
			<Popover.Trigger className={className} type="button">
				{children}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner
					align="start"
					className="wiki-entity-positioner"
					sideOffset={4}
				>
					<Popover.Popup className="wiki-entity-profile">
						<div className="wiki-entity-profile-heading">
							<Initials name={item.title} />
							<div>
								<Popover.Title>{item.title}</Popover.Title>
								{item.role && (
									<Popover.Description>
										{formatLabel(item.role)}
									</Popover.Description>
								)}
							</div>
						</div>
						<a
							href={`/dashboard/workspace/${encodeURIComponent(workspaceId)}/members`}
						>
							Workspace members <ArrowUpRight aria-hidden="true" size={14} />
						</a>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function entityHref(scope: EntityContext["scope"], item: EntityRecord) {
	switch (item.kind) {
		case "page":
			return wikiHref(scope.workspaceId, scope.projectId, item.id);
		case "project":
			return `/dashboard/workspace/${encodeURIComponent(scope.workspaceId)}/project/${encodeURIComponent(item.id)}`;
		default:
			return undefined;
	}
}

function ReferenceAction({
	className,
	item,
	context,
	children,
}: {
	className: string;
	item: EntityRecord;
	context: EntityContext;
	children: ReactNode;
}) {
	if (item.kind === "task") {
		return (
			<button
				className={className}
				onClick={() => context.openTask(item.id)}
				type="button"
				title={item.title}
			>
				{children}
			</button>
		);
	}
	if (item.kind === "user") {
		return (
			<UserDetails
				className={className}
				item={item}
				workspaceId={context.scope.workspaceId}
			>
				{children}
			</UserDetails>
		);
	}
	return (
		<a
			className={className}
			href={entityHref(context.scope, item)}
			title={item.title}
		>
			{children}
		</a>
	);
}

function CardFields({ item }: { item: EntityRecord }) {
	const dueDate = item.due ? formatDate(item.due) : null;
	const hasFields =
		item.status ||
		item.priority ||
		dueDate ||
		typeof item.taskCount === "number" ||
		item.role;
	const Icon = entityGlyphs[item.kind];
	return (
		<>
			<span className="wiki-entity-card-heading">
				{item.kind === "user" ? (
					<Initials name={item.title} />
				) : (
					<Icon aria-hidden="true" size={14} />
				)}
				<span className="wiki-entity-card-id">
					{item.key ?? entityKindLabels[item.kind]}
				</span>
				{item.assignee && (
					<span className="wiki-entity-assignee" title={item.assignee}>
						<Initials name={item.assignee} />
						<span className="sr-only">Assigned to {item.assignee}</span>
					</span>
				)}
			</span>
			<span className="wiki-entity-card-title">{item.title}</span>
			{hasFields && (
				<span className="wiki-entity-card-fields">
					{item.status && <span>{formatLabel(item.status)}</span>}
					{item.priority && (
						<span>
							<CircleAlert aria-hidden="true" size={12} />
							{formatLabel(item.priority)} priority
						</span>
					)}
					{dueDate && (
						<span>
							<CalendarDays aria-hidden="true" size={12} />
							{dueDate}
						</span>
					)}
					{typeof item.taskCount === "number" && (
						<span>
							{item.taskCount} {item.taskCount === 1 ? "task" : "tasks"}
						</span>
					)}
					{typeof item.completion === "number" && (
						<span>{item.completion}% complete</span>
					)}
					{item.role && <span>{formatLabel(item.role)}</span>}
				</span>
			)}
		</>
	);
}

function Unavailable({
	reference,
	loading,
}: {
	reference: EntityReference | null;
	loading: boolean;
}) {
	const Icon = reference ? entityGlyphs[reference.kind] : CircleAlert;
	const label = reference
		? entityKindLabels[reference.kind].toLowerCase()
		: "reference";
	return (
		<span className="wiki-entity-unavailable">
			<Icon aria-hidden="true" size={14} />
			{loading ? `Loading ${label}…` : `Unavailable ${label}`}
		</span>
	);
}

function EntityNodeView({ node, getPos, editor }: NodeViewProps) {
	const display =
		node.type.name === entityNames.card
			? "card"
			: node.type.name === entityNames.mention
				? "mention"
				: "inline";
	const reference = readEntity(node.attrs);
	const card = display === "card";
	const Icon = reference ? entityGlyphs[reference.kind] : CircleAlert;
	return (
		<NodeViewWrapper
			as={card ? "div" : "span"}
			className={card ? "wiki-entity-card" : "wiki-entity-inline"}
			contentEditable={false}
		>
			<ReferenceResolver reference={reference}>
				{({ item, loading }, context) =>
					item && context ? (
						<ReferenceAction
							className={
								card ? "wiki-entity-card-link" : "wiki-entity-inline-link"
							}
							context={context}
							item={item}
						>
							{card ? (
								<CardFields item={item} />
							) : (
								<>
									{display === "mention" ? (
										<span aria-hidden="true">@</span>
									) : (
										<Icon aria-hidden="true" size={14} />
									)}
									<span className="wiki-entity-inline-title">
										{display === "mention" && (
											<span className="sr-only">Mention </span>
										)}
										{item.title}
									</span>
								</>
							)}
						</ReferenceAction>
					) : (
						<Unavailable loading={loading} reference={reference} />
					)
				}
			</ReferenceResolver>
			{editor.isEditable && reference && (
				<DisplayMenu
					display={display}
					editor={editor}
					reference={reference}
					range={() => {
						const pos = getPos();
						return typeof pos === "number"
							? { from: pos, to: pos + node.nodeSize }
							: undefined;
					}}
				/>
			)}
		</NodeViewWrapper>
	);
}

function EntityLinkView({ editor, mark }: MarkViewProps) {
	const reference = readEntity(mark.attrs);
	const field = useRef<HTMLSpanElement>(null);
	return (
		<span className="wiki-entity-mark" ref={field}>
			<ReferenceResolver reference={reference}>
				{({ item, loading }, context) => {
					if (!item || !context)
						return (
							<span
								className="wiki-entity-mark-unavailable"
								title={loading ? "Loading reference…" : "Unavailable reference"}
							>
								<MarkViewContent />
							</span>
						);
					if (!editor.isEditable) {
						return (
							<ReferenceAction
								className="wiki-entity-mark-link"
								context={context}
								item={item}
							>
								<MarkViewContent />
							</ReferenceAction>
						);
					}
					return (
						<>
							<MarkViewContent
								className="wiki-entity-mark-text"
								title={item.title}
							/>
							<span contentEditable={false}>
								<ReferenceAction
									className="wiki-entity-mark-open"
									context={context}
									item={item}
								>
									<ArrowUpRight aria-hidden="true" size={12} />
									<span className="sr-only">Open {item.title}</span>
								</ReferenceAction>
							</span>
						</>
					);
				}}
			</ReferenceResolver>
			{editor.isEditable && reference && (
				<span contentEditable={false}>
					<DisplayMenu
						display="link"
						editor={editor}
						reference={reference}
						range={() => {
							const content = field.current?.querySelector(
								"[data-mark-view-content]",
							);
							if (!content) return undefined;
							return entityMarkRange(
								editor,
								editor.view.posAtDOM(content, 0),
								reference,
							);
						}}
					/>
				</span>
			)}
		</span>
	);
}

class EntityReactMarkView extends ReactMarkView {
	destroy() {
		this.renderer.destroy();
	}
}

export function createEntityEditorExtensions() {
	return [
		EntityInline.extend({
			addNodeView: () => ReactNodeViewRenderer(EntityNodeView, { as: "span" }),
		}),
		EntityMention.extend({
			addNodeView: () => ReactNodeViewRenderer(EntityNodeView, { as: "span" }),
		}),
		EntityCard.extend({
			addNodeView: () => ReactNodeViewRenderer(EntityNodeView),
		}),
		EntityLink.extend({
			addMarkView: () => (props) =>
				new EntityReactMarkView(EntityLinkView, props),
		}),
		EntityPickerExtension,
	];
}
