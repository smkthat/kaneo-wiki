import { useWikiT } from "../../../hooks/use-wiki-t.js";
import type { MarkViewProps } from "@tiptap/core";
import {
  MarkViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactMarkView,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { ArrowUpRight, CircleAlert } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { LiveCard } from "./card-body.js";
import { entityMarkRange } from "./commands.js";
import { type EntityContext, useEntityContext, useEntityRecord } from "./context.js";
import { entityGlyphs } from "./glyphs.js";
import { kindKeys } from "./labels.js";
import { EntityPickerExtension } from "./picker-state.js";
import {
  createEntitySchema,
  type EntityReference,
  type EntityTranslator,
  entityNames,
  readEntity,
} from "../../../../shared/document/entities/schema.js";
import { DisplayMenu, ReferenceAction } from "./reference-actions.js";

type ResolvedEntity = ReturnType<typeof useEntityRecord>;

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

function Unavailable({ reference, loading }: { reference: EntityReference | null; loading: boolean }) {
  const t = useWikiT();
  const Icon = reference ? entityGlyphs[reference.kind] : CircleAlert;
  const keys = reference
    ? kindKeys[reference.kind]
    : ({ loading: "entityLoading", unavailable: "entityUnavailable" } as const);
  return (
    <span className="wiki-entity-unavailable">
      <Icon aria-hidden="true" size={14} />
      {t(loading ? keys.loading : keys.unavailable)}
    </span>
  );
}

function EntityNodeView({ node, getPos, editor }: NodeViewProps) {
  const t = useWikiT();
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
  const t = useWikiT();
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
