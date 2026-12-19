import { defineLocale, type PlainKeys } from "../../../shared/i18n/locale.js";
import { type WikiTranslate } from "../../hooks/use-wiki-t.js";

const changes: Record<string, PlainKeys<typeof english>> = {
  Title: "comparisonTitle",
  Text: "comparisonText",
  Structure: "comparisonStructure",
  Formatting: "comparisonFormatting",
  Markdown: "comparisonMarkdown",
  Attachment: "comparisonAttachment",
  "Task link": "comparisonTask",
  "Related document": "comparisonDocument",
  "Unavailable tasks": "comparisonUnavailableTasks",
};

export function translateChange(t: WikiTranslate, kind: string) {
  return t(changes[kind] ?? "comparisonText");
}

const english = {
  comparisonCompare: "Compare",
  comparisonUnknownAuthor: "Unknown author",
  comparisonImported: "Imported",
  comparisonList: "Page revisions",
  comparisonCurrent: "Current",
  comparisonFrom: "From",
  comparisonChoose: "Choose a revision to preview.",
  comparisonBaseline: "Compare from",
  comparisonRevision: "Revision",
  comparisonSwap: "Swap revisions",
  comparisonSource: "Compare Markdown source",
  comparisonProgress: "{{kind}} · {{current}} of {{total}}",
  comparisonPrevious: "Previous change",
  comparisonNext: "Next change",
  comparisonNoChanges: "No changes",
  comparisonNoContent: "No content changes",
  comparisonUnavailable: "Unavailable task links ({{count}})",
  comparisonRemoved: "Removed",
  comparisonAdded: "Added",
  comparisonRestored: "Restored from revision {{number}}",
  comparisonContent: "Revision {{number}} content",
  comparisonStructure: "Structure",
  comparisonFormatting: "Formatting",
  comparisonText: "Text",
  comparisonMarkdown: "Markdown",
  comparisonTitle: "Title",
  comparisonAttachment: "Attachment",
  comparisonTask: "Task link",
  comparisonDocument: "Related document",
  comparisonUnavailableTasks: "Unavailable tasks",
} as const;

const russian = defineLocale(english)({
  comparisonCompare: "Сравнить",
  comparisonUnknownAuthor: "Неизвестный автор",
  comparisonImported: "Импорт",
  comparisonList: "Версии страницы",
  comparisonCurrent: "Текущая",
  comparisonFrom: "Исходная",
  comparisonChoose: "Выберите версию для просмотра.",
  comparisonBaseline: "Исходная версия",
  comparisonRevision: "Версия",
  comparisonSwap: "Поменять версии местами",
  comparisonSource: "Сравнить исходный код Markdown",
  comparisonProgress: "{{kind}} · {{current}} из {{total}}",
  comparisonPrevious: "Предыдущее изменение",
  comparisonNext: "Следующее изменение",
  comparisonNoChanges: "Изменений нет",
  comparisonNoContent: "Содержимое не изменилось",
  comparisonUnavailable: "Ссылки на недоступные задачи ({{count}})",
  comparisonRemoved: "Удалено",
  comparisonAdded: "Добавлено",
  comparisonRestored: "Восстановлено из версии {{number}}",
  comparisonContent: "Содержимое версии {{number}}",
  comparisonStructure: "Структура",
  comparisonFormatting: "Форматирование",
  comparisonText: "Текст",
  comparisonMarkdown: "Markdown",
  comparisonTitle: "Заголовок",
  comparisonAttachment: "Вложение",
  comparisonTask: "Связь с задачей",
  comparisonDocument: "Связанный документ",
  comparisonUnavailableTasks: "Недоступные задачи",
});

export const comparisonTranslations = { "en-US": english, "ru-RU": russian };
