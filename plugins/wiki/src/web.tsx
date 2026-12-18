import { defineWeb } from "@kaneo/plugin-sdk/web";
import { WikiSettingsPanel } from "./web/components/cards/panel.js";
import { WikiLogo } from "./web/components/primitives.js";
import { wikiHref } from "./web/lib/navigation.js";
import { WikiTaskPanel } from "./web/components/materials/task-panel.js";
import { translations } from "./web/translations.js";
import { WikiWorkspacePage } from "./web/components/workspace/wiki-page.js";
import "./web/wiki.css";
import "./web/components/cards/settings.css";

export default defineWeb({
  settingsPanel: WikiSettingsPanel,
  pages: [{ id: "docs", title: "wiki", icon: WikiLogo, component: WikiWorkspacePage }],
  commands: [
    {
      id: "open-wiki",
      title: "openWiki",
      run: ({ workspaceId, projectId, navigate }) => {
        const href = wikiHref(workspaceId, projectId);
        if (projectId || window.location.pathname === href) {
          if (`${window.location.pathname}${window.location.hash}` !== href) window.location.assign(href);
        } else navigate(href);
      },
    },
  ],
  taskPanels: [{ id: "linked-pages", title: "linkedPages", component: WikiTaskPanel }],
  translations,
});
