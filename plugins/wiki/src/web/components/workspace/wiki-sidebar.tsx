import { Select } from "@base-ui/react/select";
import { Input, Separator } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ChevronsDownUp, ChevronsUpDown, Settings } from "lucide-react";
import { type MouseEvent, type Ref, useId, useState } from "react";
import type { PageSummary, ProjectRef } from "../../../contracts.js";
import { LoadState, WikiButton, WikiIcon } from "../primitives.js";
import { wikiHref } from "../../lib/navigation.js";
import { expandableIds, type PageNode } from "../../lib/page-tree.js";
import "./project-picker.css";

type TreeProps = {
  nodes: PageNode[];
  currentId: string | null;
  workspaceId: string;
  projectId: string;
  onPage: (event: MouseEvent<HTMLAnchorElement>) => void;
  depth?: number;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
};

function TreeList({ nodes, currentId, workspaceId, projectId, onPage, depth = 0, collapsed, onToggle }: TreeProps) {
  const t = useWikiT();
  const id = useId();

  return (
    <ul className="wiki-tree-list">
      {nodes.map(({ page, children }) => {
        const expanded = !collapsed.has(page.id);
        const childId = `${id}-${encodeURIComponent(page.id)}`;
        return (
          <li key={page.id}>
            <div className="wiki-tree-row">
              {children.length ? (
                <WikiButton
                  aria-controls={childId}
                  aria-expanded={expanded}
                  aria-label={t(expanded ? "collapsePage" : "expandPage", {
                    title: page.title,
                  })}
                  className="wiki-tree-toggle"
                  onClick={() => onToggle(page.id)}
                  size="icon-xs"
                  variant="ghost"
                >
                  <WikiIcon name="chevron" />
                </WikiButton>
              ) : (
                <span aria-hidden="true" className="wiki-tree-spacer" />
              )}
              <a
                aria-current={page.id === currentId ? "page" : undefined}
                className="wiki-tree-link"
                href={wikiHref(workspaceId, projectId, page.id)}
                onClick={onPage}
                title={page.title}
              >
                <WikiIcon name="file" />
                <span>{page.title}</span>
              </a>
            </div>
            {children.length ? (
              <div className={depth < 5 ? "wiki-tree-children" : undefined} hidden={!expanded} id={childId}>
                <TreeList
                  collapsed={collapsed}
                  onToggle={onToggle}
                  currentId={currentId}
                  depth={depth + 1}
                  nodes={children}
                  onPage={onPage}
                  projectId={projectId}
                  workspaceId={workspaceId}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type ProjectPickerProps = {
  projects: ProjectRef[];
  projectId: string | null;
  onProject: (id: string | null) => void;
};

export function ProjectPicker({ projects, projectId, onProject }: ProjectPickerProps) {
  const t = useWikiT();
  const choices = [
    { value: "", label: t("chooseProject") },
    ...projects.map(({ id, name }) => ({ value: id, label: name })),
  ];
  return (
    <Select.Root
      disabled={projects.length === 0}
      items={choices}
      onValueChange={(value) => onProject(value || null)}
      value={projectId ?? ""}
    >
      <Select.Trigger aria-label={t("project")} className="wiki-project-picker" render={<WikiButton size="default" />}>
        <WikiIcon name="book" />
        <Select.Value className="wiki-project-value" />
        <Select.Icon className="wiki-project-chevron">
          <WikiIcon name="chevrons" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          align="start"
          alignItemWithTrigger={false}
          className="wiki-popup-positioner wiki-project-positioner"
          sideOffset={4}
        >
          <Select.Popup className="wiki-popup">
            <Select.List className="wiki-popup-list">
              {choices.map(({ label, value }) => (
                <Select.Item className="wiki-popup-item wiki-project-item" key={value} value={value}>
                  <Select.ItemIndicator className="wiki-project-indicator">
                    <WikiIcon name="check" />
                  </Select.ItemIndicator>
                  <Select.ItemText className="wiki-project-item-text">{label}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

type SidebarProps = ProjectPickerProps & {
  workspaceId: string;
  onNavigate?: () => void;
  onSettings?: () => void;
  tree?: {
    nodes: PageNode[];
    currentId: string | null;
    search: string;
    labelSearch?: React.ReactNode;
    hasFilters?: boolean;
    onSearch: (value: string) => void;
    results: PageSummary[] | undefined;
    loading: boolean;
    error: boolean;
    retry: () => void;
    onNew?: () => void;
    trashOpen: boolean;
    trashTrigger: Ref<HTMLButtonElement>;
    onTrash: () => void;
    onPage: () => boolean;
  };
};

export function WikiSidebar({
  projects,
  projectId,
  workspaceId,
  onProject,
  onNavigate,
  onSettings,
  tree,
}: SidebarProps) {
  const t = useWikiT();
  const id = useId();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const branches = expandableIds(tree?.nodes ?? []);
  const allCollapsed = branches.size > 0 && [...branches].every((id) => collapsed.has(id));
  function onToggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openPage(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!tree?.onPage()) {
      event.preventDefault();
      return;
    }
    onNavigate?.();
  }
  return (
    <aside aria-label={t("pages")} className="wiki-sidebar">
      <div className="wiki-project-row">
        <ProjectPicker
          onProject={(id) => {
            onProject(id);
            onNavigate?.();
          }}
          projectId={projectId}
          projects={projects}
        />
        {onSettings && (
          <WikiButton
            className="wiki-card-settings-link"
            size="icon-sm"
            variant="ghost"
            title={t("cardSettings")}
            aria-label={t("cardSettings")}
            onClick={() => {
              onNavigate?.();
              onSettings();
            }}
          >
            <Settings aria-hidden="true" size={16} />
          </WikiButton>
        )}
      </div>
      {tree && projectId ? (
        <>
          <div className="wiki-sidebar-header">
            <span>{t("pages")}</span>
            <div className="wiki-actions">
              <WikiButton
                size="icon-xs"
                variant="ghost"
                disabled={!branches.size}
                aria-label={t(allCollapsed ? "expandAllPages" : "collapseAllPages")}
                title={t(allCollapsed ? "expandAllPages" : "collapseAllPages")}
                onClick={() => setCollapsed(allCollapsed ? new Set() : branches)}
              >
                {allCollapsed ? (
                  <ChevronsUpDown aria-hidden="true" size={14} />
                ) : (
                  <ChevronsDownUp aria-hidden="true" size={14} />
                )}
              </WikiButton>
              {tree.onNew ? (
                <WikiButton
                  aria-label={t("newPage")}
                  onClick={() => {
                    tree.onNew?.();
                    onNavigate?.();
                  }}
                  size="icon-sm"
                  title={t("newPage")}
                  variant="ghost"
                >
                  <WikiIcon name="plus" />
                </WikiButton>
              ) : null}
            </div>
          </div>
          <div className="wiki-sidebar-content" id={id}>
            {tree.labelSearch ?? (
              <div className="wiki-search">
                <WikiIcon name="search" />
                <Input
                  aria-label={t("search")}
                  autoComplete="off"
                  maxLength={512}
                  name="wiki-search"
                  onChange={(event) => tree.onSearch(event.target.value)}
                  placeholder={t("search")}
                  type="search"
                  value={tree.search}
                />
              </div>
            )}
            <nav aria-label={t("documentation")} className="wiki-tree">
              {tree.loading || tree.error ? (
                <LoadState error={tree.error} retry={tree.retry} skeleton="list" />
              ) : tree.search.trim() || tree.hasFilters ? (
                <>
                  <p className="wiki-tree-label">{t("searchResults")}</p>
                  {tree.results?.length ? (
                    <ul className="wiki-tree-list">
                      {tree.results.map((page) => (
                        <li key={page.id}>
                          <a
                            aria-current={page.id === tree.currentId ? "page" : undefined}
                            className="wiki-tree-link wiki-search-result"
                            href={wikiHref(workspaceId, projectId, page.id)}
                            onClick={openPage}
                            title={page.title}
                          >
                            <WikiIcon name="file" />
                            <span>{page.title}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="wiki-tree-message" role="status">
                      {t("searchEmpty")}
                    </p>
                  )}
                </>
              ) : tree.nodes.length ? (
                <TreeList
                  collapsed={collapsed}
                  onToggle={onToggle}
                  currentId={tree.currentId}
                  nodes={tree.nodes}
                  onPage={openPage}
                  projectId={projectId}
                  workspaceId={workspaceId}
                />
              ) : (
                <p className="wiki-tree-message">{t("empty")}</p>
              )}
            </nav>
            <Separator className="wiki-sidebar-separator" />
            <WikiButton
              aria-pressed={tree.trashOpen}
              className="wiki-sidebar-trash"
              onClick={() => {
                tree.onTrash();
                onNavigate?.();
              }}
              ref={tree.trashTrigger}
              variant="ghost"
            >
              <WikiIcon name="trash" />
              {t("trash")}
            </WikiButton>
          </div>
        </>
      ) : null}
    </aside>
  );
}
