/** Render available entity fields and grouped custom values in card order. */
import { type WikiTranslate } from "../../../hooks/use-wiki-t.js";
import {
  Calendar,
  CalendarDays,
  CircleCheckBig,
  Clock3,
  FolderClosed,
  Hash,
  History,
  List,
  ListChecks,
  ListTodo,
  ListTree,
  Mail,
  Repeat2,
  SquareCheck,
  SquareChevronDown,
  Type,
  UserRound,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import type { CardView, CustomField } from "../../../../card-preferences.js";
import type { PriorityStyle } from "../../../lib/cards/personal.js";
import { CardAvatar, Chip, type GroupEntry, groupChips, PriorityChip } from "./card-chips.js";
import type { Recurrence } from "./card-data.js";
import { cardDate, customDisplay } from "./card-text.js";
import type { EntityRecord } from "./data.js";
import { priorityLabel, roleLabel, statusLabel } from "./labels.js";

const fieldIcons = new Map([
  ["text", Type],
  ["number", Hash],
  ["date", Calendar],
  ["boolean", SquareCheck],
  ["dropdown", SquareChevronDown],
  ["multiselect", List],
]);

/** Skip unavailable values without shifting later chips into the wrong field. */
function customEntries(item: EntityRecord, view: CardView, fields: CustomField[], locale: string) {
  const entries: GroupEntry[] = [];
  if (!item.values) return entries;
  const definitions = new Map(fields.map((field) => [`custom:${field.id}`, field]));
  for (const id of view.order) {
    const field = definitions.get(id);
    if (!field || !view.visible[id] || !Object.hasOwn(item.values, field.id)) continue;
    const raw = item.values[field.id];
    if (raw === undefined) continue;
    const text = customDisplay(field, raw, locale);
    if (!text) continue;
    const expanded =
      field.type === "boolean" ? field.name : `${field.name} · ${customDisplay(field, raw, locale, true)}`;
    entries.push({
      id,
      text,
      label: expanded,
      expanded,
      icon: fieldIcons.get(field.type),
    });
  }
  return entries;
}

function repeatLabel(rule: Recurrence, t: WikiTranslate) {
  const units = {
    daily: "day",
    weekly: "week",
    monthly: "month",
    yearly: "year",
  };
  const locale = t("locale");
  const interval = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[rule.frequency],
    unitDisplay: "long",
  }).format(rule.interval);
  const summary = t("entityRecurs", { interval });
  if (rule.frequency !== "weekly" || !rule.weekdays?.length) return summary;
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  });
  const days = [...rule.weekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((day) => weekday.format(Date.UTC(2026, 9, 4 + day)));
  return `${summary} · ${new Intl.ListFormat(locale).format(days)}`;
}

/** Associate compact and expanded task cells with their original field identifiers. */
function taskFields(
  item: EntityRecord,
  view: CardView,
  custom: CustomField[],
  priorityStyle: PriorityStyle,
  t: WikiTranslate,
  compact: boolean,
) {
  const cells = new Map<string, ReactNode>();
  const locale = t("locale");
  if (item.key) cells.set("number", <Chip text={item.key} />);
  if (item.assignee) {
    const label = t("entityAssigned", { name: item.assignee });
    cells.set(
      "person",
      <span className="wiki-entity-assignee" title={label}>
        <CardAvatar name={item.assignee} image={item.image} />
        <span className="wiki-visually-hidden">{label}</span>
      </span>,
    );
  }
  if (item.status) {
    const translated = statusLabel(item.status, t);
    const text = translated === item.status ? item.columnName || translated : translated;
    cells.set("status", <Chip text={text} />);
  }
  if (compact) return cells;
  if (item.priority && item.priority !== "no-priority") {
    cells.set(
      "priority",
      <PriorityChip priority={item.priority} label={priorityLabel(item.priority, t)} style={priorityStyle} />,
    );
  }
  for (const id of ["due", "start", "created"] as const) {
    const value = item[id];
    if (!value) continue;
    const date = cardDate(value, locale);
    if (!date) continue;
    const key = (
      {
        due: "entityDue",
        start: "entityStarts",
        created: "entityCreated",
      } as const
    )[id];
    const icon = { due: Calendar, start: CalendarDays, created: Clock3 }[id];
    cells.set(
      id,
      <Chip
        icon={icon}
        text={id === "due" ? date : t(key, { date })}
        label={t(key, { date: cardDate(value, locale, true) ?? date })}
      />,
    );
  }
  if (view.visible.labels && item.labels?.length) {
    const sorter = new Intl.Collator(locale, {
      sensitivity: "base",
      numeric: true,
    });
    const entries = item.labels
      .map(({ name, id, color }) => ({ id, color, text: name, expanded: name }))
      .sort((a, b) => sorter.compare(a.text, b.text));
    cells.set("labels", groupChips(entries, t("entityMoreLabels", { total: entries.length - 2 }), true));
  }
  if (item.recurrence && view.visible.repeat)
    cells.set("repeat", <Chip icon={Repeat2} label={repeatLabel(item.recurrence, t)} />);
  const subtasks = item.subtasks;
  if (subtasks && subtasks.total > 0) {
    cells.set(
      "sub",
      <Chip icon={ListTree} text={`${subtasks.completed}/${subtasks.total}`} label={t("entitySubtasks", subtasks)} />,
    );
  }
  const checklist = item.checklist;
  if (checklist) {
    cells.set(
      "list",
      <Chip
        icon={ListChecks}
        text={`${checklist.completed}/${checklist.total}`}
        label={t("entityChecklist", checklist)}
      />,
    );
  }
  const entries = customEntries(item, view, custom, locale);
  const chips = groupChips(entries, t("entityMoreFields", { total: entries.length - 2 }));
  chips.forEach((chip, index) => {
    const entry = entries[index];
    if (entry) cells.set(entry.id, chip);
  });
  return cells;
}

export function cardFields(
  item: EntityRecord,
  view: CardView,
  custom: CustomField[],
  priorityStyle: PriorityStyle,
  t: WikiTranslate,
  compact: boolean,
) {
  if (item.kind === "task") return taskFields(item, view, custom, priorityStyle, t, compact);
  const cells = new Map<string, ReactNode>();
  if (item.kind === "user") {
    if (item.role) cells.set("role", <Chip icon={Users} text={roleLabel(item.role, t)} />);
    if (item.email) cells.set("email", <Chip icon={Mail} text={item.email} />);
  }
  if (item.kind === "project") {
    if (item.key) cells.set("code", <Chip text={item.key} />);
    if (typeof item.taskCount === "number")
      cells.set("count", <Chip icon={ListTodo} text={t("entityTasks", { count: item.taskCount })} />);
    if (typeof item.completion === "number")
      cells.set("progress", <Chip icon={CircleCheckBig} text={t("entityCompletion", { percent: item.completion })} />);
  }
  if (item.kind === "page") {
    const date = item.updated && cardDate(item.updated, t("locale"));
    if (date)
      cells.set(
        "updated",
        <Chip
          icon={Clock3}
          text={t("entityUpdated", { date })}
          label={t("entityUpdated", {
            date: cardDate(item.updated ?? "", t("locale"), true) ?? date,
          })}
        />,
      );
    if (typeof item.revision === "number")
      cells.set("revision", <Chip icon={History} text={t("entityRevision", { revision: item.revision })} />);
    if (item.author)
      cells.set(
        "author",
        <Chip icon={UserRound} text={item.author} label={t("entityRevisionAuthor", { name: item.author })} />,
      );
    if (item.parent)
      cells.set(
        "parent",
        <Chip icon={FolderClosed} text={item.parent} label={t("entityParent", { name: item.parent })} />,
      );
  }
  return cells;
}
