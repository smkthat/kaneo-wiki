import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import type { Editor, MarkViewProps, Range } from "@tiptap/core";
import {
  MarkViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactMarkView,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { ArrowUpRight, CircleAlert, Ellipsis } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { wikiHref } from "../../navigation.js";
import { LiveCard } from "./card-body.js";
import { CardAvatar } from "./card-chips.js";
import { entityMarkRange, switchEntityDisplay } from "./commands.js";
import { useEntityContext, useEntityRecord } from "./context.js";
import type { EntityRecord } from "./data.js";
import { entityGlyphs } from "./glyphs.js";
import { displayKeys, kindKeys, roleLabel } from "./labels.js";
import { EntityPickerExtension } from "./picker-state.js";
import {
  createEntitySchema,
  type EntityDisplay,
  type EntityReference,
  type EntityTranslator,
  entityNames,
  readEntity,
} from "./schema.js";

type ResolvedEntity = ReturnType<typeof useEntityRecord>;
type EntityContext = NonNullable<ReturnType<typeof useEntityContext>>;
type EntityRender = (resolved: ResolvedEntity, context?: EntityContext) => ReactNode;

function ReferenceResolver({ reference, children }: { reference: EntityReference | null; children: EntityRender }) {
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
  const t = useT();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={t("entityChangeDisplay")}
        className="wiki-entity-display-trigger"
        render={<Button size="icon-xs" type="button" variant="ghost" />}
        title={t("entityChangeDisplay")}
      >
        <Ellipsis aria-hidden="true" size={14} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" className="wiki-entity-positioner" sideOffset={4}>
          <Menu.Popup className="wiki-entity-menu">
            {Object.entries(displayKeys).map(([key, label]) => {
              const mode = key as EntityDisplay;
              return (
                <Menu.Item
                  className="wiki-entity-menu-item"
                  disabled={mode === display}
                  key={mode}
                  onClick={() => {
                    const selected = range();
                    if (selected && switchEntityDisplay(editor, selected, reference, display, mode, t))
                      editor.view.focus();
                  }}
                >
                  {t(label)}
                </Menu.Item>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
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
  const t = useT();
  return (
    <Popover.Root>
      <Popover.Trigger className={className} type="button">
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" className="wiki-entity-positioner" sideOffset={4}>
          <Popover.Popup className="wiki-entity-profile">
            <div className="wiki-entity-profile-heading">
              <CardAvatar name={item.title} />
              <div>
                <Popover.Title>{item.title}</Popover.Title>
                {item.role && <Popover.Description>{roleLabel(item.role, t)}</Popover.Description>}
              </div>
            </div>
            <a href={`/dashboard/workspace/${encodeURIComponent(workspaceId)}/members`}>
              {t("entityMembers")} <ArrowUpRight aria-hidden="true" size={14} />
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
      <button className={className} onClick={() => context.openTask(item.id)} type="button" title={item.title}>
        {children}
      </button>
    );
  }
  if (item.kind === "user") {
    return (
      <UserDetails className={className} item={item} workspaceId={context.scope.workspaceId}>
        {children}
      </UserDetails>
    );
  }
  return (
    <a className={className} href={entityHref(context.scope, item)} title={item.title}>
      {children}
    </a>
  );
}

function Unavailable({ reference, loading }: { reference: EntityReference | null; loading: boolean }) {
  const t = useT();
  const Icon = reference ? entityGlyphs[reference.kind] : CircleAlert;
  const keys = reference ? kindKeys[reference.kind] : { loading: "entityLoading", unavailable: "entityUnavailable" };
  return (
    <span className="wiki-entity-unavailable">
      <Icon aria-hidden="true" size={14} />
      {t(loading ? keys.loading : keys.unavailable)}
    </span>
  );
}

function EntityNodeView({ node, getPos, editor }: NodeViewProps) {
  const t = useT();
  const display =
    node.type.name === entityNames.card ? "card" : node.type.name === entityNames.mention ? "mention" : "inline";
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
            card ? (
              <LiveCard
                item={item}
                context={context}
                action={(header) => (
                  <ReferenceAction className="wiki-entity-card-link" context={context} item={item}>
                    {header}
                  </ReferenceAction>
                )}
              />
            ) : (
              <ReferenceAction className="wiki-entity-inline-link" context={context} item={item}>
                {display === "mention" ? <span aria-hidden="true">@</span> : <Icon aria-hidden="true" size={14} />}
                <span className="wiki-entity-inline-title">
                  {display === "mention" && <span className="sr-only">{t("entityMention")} </span>}
                  {item.title}
                </span>
              </ReferenceAction>
            )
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
            return typeof pos === "number" ? { from: pos, to: pos + node.nodeSize } : undefined;
          }}
        />
      )}
    </NodeViewWrapper>
  );
}

function EntityLinkView({ editor, mark }: MarkViewProps) {
  const t = useT();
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
                title={loading ? t("entityLoading") : t("entityUnavailable")}
              >
                <MarkViewContent />
              </span>
            );
          if (!editor.isEditable) {
            return (
              <ReferenceAction className="wiki-entity-mark-link" context={context} item={item}>
                <MarkViewContent />
              </ReferenceAction>
            );
          }
          return (
            <>
              <MarkViewContent className="wiki-entity-mark-text" title={item.title} />
              <span contentEditable={false}>
                <ReferenceAction className="wiki-entity-mark-open" context={context} item={item}>
                  <ArrowUpRight aria-hidden="true" size={12} />
                  <span className="sr-only">{t("entityOpen", { title: item.title })}</span>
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
              const content = field.current?.querySelector("[data-mark-view-content]");
              if (!content) return undefined;
              return entityMarkRange(editor, editor.view.posAtDOM(content, 0), reference);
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

export function createEntityEditorExtensions(t?: EntityTranslator) {
  const [EntityInline, EntityMention, EntityCard, EntityLink] = createEntitySchema(t);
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
      addMarkView: () => (props) => new EntityReactMarkView(EntityLinkView, props),
    }),
    EntityPickerExtension,
  ];
}
