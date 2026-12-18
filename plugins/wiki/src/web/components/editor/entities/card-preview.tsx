import { useWikiT, type WikiTranslate } from "../../../hooks/use-wiki-t.js";
import type { CardKind, CardView, CustomField } from "../../../../card-preferences.js";
import { useCardPreferences } from "../../cards/preferences.js";
import { CardBody } from "./card-body.js";
import type { EntityRecord } from "./data.js";
import "./entities.css";

function sampleValue(type: string, t: WikiTranslate) {
  switch (type) {
    case "number":
      return "5";
    case "boolean":
      return "true";
    case "date":
      return "2026-12-19";
    case "dropdown":
      return t("entityExamplePhase");
    case "multiselect":
      return JSON.stringify([t("entityExampleWeb"), "iOS", "Android"]);
    default:
      return t("entityExampleTeam");
  }
}

function example(kind: CardKind, completed: boolean, custom: CustomField[], t: WikiTranslate): EntityRecord {
  const id = "preview";
  switch (kind) {
    case "task": {
      return {
        kind,
        id,
        completed,
        title: t("entityExampleTask"),
        key: "lms-1",
        excerpt: t("entityExampleTaskText"),
        checklist: { completed: completed ? 7 : 3, total: 7 },
        status: completed ? "done" : "to-do",
        assignee: t("entityExamplePerson"),
        priority: "medium",
        due: "2026-12-18",
        start: "2026-12-08",
        created: "2026-12-05",
        subtasks: { completed: completed ? 5 : 2, total: 5 },
        recurrence: { frequency: "weekly", interval: 1 },
        labels: [
          { id: "docs", name: t("entityExampleDocs"), color: "#9d93ed" },
          { id: "release", name: t("entityExampleRelease"), color: "#5fbca2" },
          { id: "test", name: t("entityExampleTest"), color: "#e8a94b" },
          { id: "course", name: t("entityExampleCourse"), color: "#6399dc" },
        ],
        values: Object.fromEntries(custom.map((field) => [field.id, sampleValue(field.type, t)])),
      };
    }
    case "project":
      return {
        kind,
        id,
        key: "LMS",
        title: t("entityExampleProject"),
        excerpt: t("entityExampleProjectText"),
        taskCount: 24,
        completion: 75,
      };
    case "page":
      return {
        kind,
        id,
        title: t("entityExamplePage"),
        excerpt: t("entityExamplePageText"),
        updated: "2026-12-12",
        revision: 4,
        author: t("entityExamplePerson"),
        parent: t("entityExampleParent"),
      };
    case "user":
      return {
        kind,
        id,
        title: t("entityExamplePerson"),
        role: "member",
        email: "anna@example.com",
      };
  }
}

export function CardPreview({ kind, view, completed }: { kind: CardKind; view: CardView; completed: boolean }) {
  const t = useWikiT();
  const { custom } = useCardPreferences();
  return (
    <div className="wiki-entity-card wiki-entity-preview">
      <div className="wiki-entity-card-layout">
        <CardBody item={example(kind, completed, custom, t)} view={view} />
      </div>
    </div>
  );
}
