import { type SettingsPanelProps, useCurrentUser } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useState } from "react";
import { LoadState, WikiButton, WikiIcon } from "../primitives.js";
import { cardSettingsHref } from "../../lib/navigation.js";
import { ProjectPicker } from "../workspace/wiki-sidebar.js";
import { useWikiProjects } from "../../hooks/queries/use-wiki-projects.js";
export function WikiSettingsPanel({ workspaceId }: SettingsPanelProps) {
  const t = useWikiT();
  const user = useCurrentUser();
  const projects = useWikiProjects(workspaceId, user?.id);
  const [selection, select] = useState<string | null>(null);
  if (!projects.isFetchedAfterMount || !projects.data || projects.isError) {
    return <LoadState error={projects.isError || projects.data === null} retry={() => void projects.refetch()} />;
  }
  const list = projects.data;
  const project = list.find((item) => item.id === selection) ?? (list.length === 1 ? list[0] : null);
  return (
    <div className="wiki-settings-entry">
      <strong>{t("cardSettings")}</strong>
      {list.length ? (
        <>
          <ProjectPicker projects={list} projectId={project?.id ?? null} onProject={select} />
          <WikiButton
            disabled={!project}
            onClick={() => {
              if (project) window.location.assign(cardSettingsHref(workspaceId, project.id, null));
            }}
          >
            {t("cardDisplay")} <WikiIcon name="arrowUpRight" />
          </WikiButton>
        </>
      ) : (
        <span>{t("noProjects")}</span>
      )}
    </div>
  );
}
