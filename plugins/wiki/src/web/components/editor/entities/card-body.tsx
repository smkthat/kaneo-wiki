import { useWikiT } from "../../../hooks/use-wiki-t.js";
import { CircleCheckBig, CircleDashed, FileText, PanelsTopLeft } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { CardView } from "../../../../card-preferences.js";
import { useCardPreferences } from "../../cards/preferences.js";
import { CardAvatar, Chip } from "./card-chips.js";
import { useCardVisibility, usePageDetails, useTaskDetails } from "./card-details.js";
import { cardFields } from "./card-fields.js";
import type { EntityContext } from "./context.js";
import type { EntityRecord } from "./data.js";
import { kindKeys } from "./labels.js";

type CardAction = (header: ReactNode) => ReactNode;

type BodyProps = {
  item: EntityRecord;
  view: CardView;
  action?: CardAction;
};

// Size from the text column alone so a wrapped name or email can also shrink again.
function fitUserAvatar(details: HTMLSpanElement | null) {
  const card = details?.parentElement;
  if (!details || !card || typeof ResizeObserver === "undefined") return;
  const resize = () => card.style.setProperty("--wiki-avatar-size", `${details.offsetHeight}px`);
  resize();
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(resize);
  });
  observer.observe(details);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

export function CardBody({ item, view, action }: BodyProps) {
  const t = useWikiT();
  const { custom, priorityStyle } = useCardPreferences();
  const completed = item.kind === "task" && item.completed;
  const compact = !!completed && !view.visible.done;
  const archived = item.kind === "project" && item.status === "archived";
  const Icon =
    item.kind === "page"
      ? FileText
      : item.kind === "project"
        ? PanelsTopLeft
        : completed
          ? CircleCheckBig
          : CircleDashed;
  const cells = cardFields(item, view, custom, priorityStyle, t, compact);
  const order = view.order.filter((id) => cells.has(id) && (view.visible[id] || (id === "status" && completed)));
  const leadingKey = order[0] === "number" || order[0] === "code";
  if (leadingKey) order.shift();
  const leadingPerson = order[0] === "person";
  if (leadingPerson) order.shift();
  const excerpt = view.lines && !compact ? item.excerpt : undefined;
  const header = (
    <>
      <span className="wiki-entity-card-heading" data-completed={completed || undefined}>
        {item.kind !== "user" && <Icon aria-hidden="true" size={14} />}
        <span className="wiki-entity-card-id">{leadingKey ? item.key : t(kindKeys[item.kind].label)}</span>
        {leadingPerson && cells.get("person")}
      </span>
      <span className="wiki-entity-card-title">{item.title}</span>
      {excerpt && (
        <span className="wiki-entity-card-excerpt" style={{ WebkitLineClamp: view.lines }}>
          {excerpt}
        </span>
      )}
    </>
  );
  const fields = (archived || !!order.length) && (
    <span className="wiki-entity-card-fields">
      {archived && <Chip text={t("entityArchived")} />}
      {order.map((id) => (
        <Fragment key={id}>{cells.get(id)}</Fragment>
      ))}
    </span>
  );
  if (item.kind === "user") {
    const profile = (
      <span className="wiki-entity-user-card">
        <span className="wiki-entity-user-avatar">
          <CardAvatar name={item.title} image={item.image} />
        </span>
        <span ref={fitUserAvatar}>
          {header}
          {fields}
        </span>
      </span>
    );
    return action ? action(profile) : profile;
  }
  return (
    <>
      {action ? action(header) : header}
      {fields}
    </>
  );
}

type LiveProps = BodyProps & { context: EntityContext; active: boolean };

function TaskCard({ context, item, view, active, action }: LiveProps) {
  const { custom } = useCardPreferences();
  const task = useTaskDetails(context, item, active, view, custom);
  return <CardBody item={task} view={view} action={action} />;
}

function PageCard({ context, item, view, active, action }: LiveProps) {
  const page = usePageDetails(context, item, active, view);
  return <CardBody item={page} view={view} action={action} />;
}

export function LiveCard({
  context,
  item,
  action,
}: {
  context: EntityContext;
  item: EntityRecord;
  action: CardAction;
}) {
  const { views, loading, articleVisible } = useCardPreferences();
  const { ref, visible } = useCardVisibility();
  const view = views[item.kind];
  const props = {
    context,
    item,
    view,
    action,
    active: articleVisible && visible && !loading,
  };
  return (
    <div className="wiki-entity-card-layout" ref={ref}>
      {item.kind === "task" ? (
        <TaskCard {...props} />
      ) : item.kind === "page" ? (
        <PageCard {...props} />
      ) : (
        <CardBody item={item} view={view} action={action} />
      )}
    </div>
  );
}
