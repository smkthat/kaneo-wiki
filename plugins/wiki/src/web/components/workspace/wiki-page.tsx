import { useCurrentUser, type WorkspacePageProps } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useWikiProjects } from "../../hooks/queries/use-wiki-projects.js";
import { LoadState, WikiEmptyState } from "../primitives.js";
import { WikiLocation, useWikiNavigation } from "../../lib/navigation.js";
import { WikiLayout } from "./wiki-layout.js";
import { WikiConfirm } from "../panel-controls.js";
import { ProjectPicker, WikiSidebar } from "./wiki-sidebar.js";
import { ProjectView } from "./project-view.js";
export function WikiWorkspacePage({ workspaceId }: WorkspacePageProps) {
  const user = useCurrentUser();
  return user ? (
    <WikiWorkspace key={`${user.id}/${workspaceId}`} userId={user.id} workspaceId={workspaceId} />
  ) : (
    <div className="wiki-root">
      <div className="wiki-document">
        <LoadState skeleton="document" />
      </div>
    </div>
  );
}

function WikiWorkspace({ workspaceId, userId }: { workspaceId: string; userId: string }) {
  const t = useWikiT();
  const navigation = useWikiNavigation(workspaceId);
  const projectsQuery = useWikiProjects(workspaceId, userId, navigation.selection.projectId);
  const projects = projectsQuery.data ?? [];
  const project = projects.find(({ id }) => id === navigation.selection.projectId);

  return (
    <div className="wiki-root">
      <WikiConfirm
        confirmLabel={t("discardDraft")}
        description={navigation.pending ? t(navigation.pending.messageKey) : undefined}
        destructive
        onConfirm={navigation.discardAndLeave}
        onOpenChange={(open) => {
          if (!open) navigation.cancelLeave();
        }}
        open={navigation.pending !== null}
        returnFocus={navigation.pending?.trigger}
        title={t("discardDraft")}
      />
      {!projectsQuery.isFetchedAfterMount || projectsQuery.isPending || !projectsQuery.data ? (
        <div className="wiki-document">
          <LoadState
            error={projectsQuery.isError || projectsQuery.data === null}
            retry={() => void projectsQuery.refetch()}
            skeleton="document"
          />
        </div>
      ) : project ? (
        <WikiLocation.Provider value={navigation.location}>
          <ProjectView
            key={project.id}
            navigation={navigation}
            project={project}
            projects={projects}
            scope={{
              userId,
              workspaceId,
              projectId: project.id,
              projectSlug: project.slug,
            }}
          />
        </WikiLocation.Provider>
      ) : (
        <WikiLayout
          storageKey={`wiki-sidebar-width:${userId}:${workspaceId}`}
          sidebar={(closeSidebar) => (
            <WikiSidebar
              onNavigate={closeSidebar}
              onProject={navigation.navigate}
              projectId={null}
              projects={projects}
              workspaceId={workspaceId}
            />
          )}
        >
          <div className="wiki-main">
            <WikiEmptyState
              description={t(
                navigation.selection.projectId
                  ? "projectUnavailable"
                  : projects.length
                    ? "chooseProjectDescription"
                    : "noProjects",
              )}
              title={t("documentation")}
            >
              {projects.length > 0 && (
                <ProjectPicker projects={projects} projectId={null} onProject={navigation.navigate} />
              )}
            </WikiEmptyState>
          </div>
        </WikiLayout>
      )}
    </div>
  );
}
