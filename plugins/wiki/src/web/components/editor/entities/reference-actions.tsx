/** Render editor actions for Wiki references using the host's navigation and member controls. */
import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import type { Editor, Range } from "@tiptap/core";
import { ArrowUpRight, Ellipsis } from "lucide-react";
import type { ReactNode } from "react";
import { wikiHref } from "../../../lib/navigation.js";
import { CardAvatar } from "./card-chips.js";
import { switchEntityDisplay } from "./commands.js";
import type { EntityContext } from "./context.js";
import type { EntityRecord } from "./data.js";
import { displayKeys, roleLabel } from "./labels.js";
import type { EntityDisplay, EntityReference } from "../../../../shared/document/entities/schema.js";
import { canCreateEntityDisplay } from "../../../../shared/document/entities/display-policy.js";

export function DisplayMenu({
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
  const t = useWikiT();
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
              if (!canCreateEntityDisplay(reference.kind, mode)) return null;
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
  const t = useWikiT();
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

/** Build a workspace-scoped URL only for references that navigate through a link. */
function entityHref(scope: EntityContext["scope"], kind: "page" | "project", id: string): string {
  switch (kind) {
    case "page":
      return wikiHref(scope.workspaceId, scope.projectId, id);
    case "project":
      return `/dashboard/workspace/${encodeURIComponent(scope.workspaceId)}/project/${encodeURIComponent(id)}`;
  }
}

/** Open tasks and member details in place, leaving page and project navigation to the browser. */
export function ReferenceAction({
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
    <a className={className} href={entityHref(context.scope, item.kind, item.id)} title={item.title}>
      {children}
    </a>
  );
}
