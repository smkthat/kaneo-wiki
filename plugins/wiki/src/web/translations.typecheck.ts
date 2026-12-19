import { assembleLocale, defineLocale, definePartialLocale } from "../shared/i18n/locale.js";
import { translations } from "./translations.js";
import type { WikiTranslate } from "./hooks/use-wiki-t.js";

// Compiled by tsc only. A missing diagnostic makes @ts-expect-error fail.
const english = { save: "Save", restoreRevisionConfirm: "Restore {{source}} after {{head}}?" } as const;
const required = defineLocale(english);
const partial = definePartialLocale(english);
required({ save: "Сохранить", restoreRevisionConfirm: "После {{head}} вернуть {{source}}?" });
partial({ save: "Speichern" });
// @ts-expect-error Missing mandatory key.
required({ save: "Сохранить" });
// @ts-expect-error Missing head.
required({ save: "Сохранить", restoreRevisionConfirm: "Вернуть {{source}}?" });
// @ts-expect-error Partial entries must use the right variables.
partial({ restoreRevisionConfirm: "{{source}} {{version}}" });
// @ts-expect-error Unknown key.
partial({ sav: "Save" });
// @ts-expect-error A partial entry cannot be empty.
partial({ save: "   " });
// @ts-expect-error Extra variables.
partial({ save: "Save {{name}}" });
// @ts-expect-error Missing real catalog entry.
defineLocale(translations["en-US"])({ save: "Сохранить" });

export function checkCalls(t: WikiTranslate) {
  t("restoreRevisionConfirm", { source: 1, head: 2 });
  t("editorWords", { count: 2 });
  t("save");
  // @ts-expect-error Incorrect key.
  t("savePageMissing");
  // @ts-expect-error Missing head.
  t("restoreRevisionConfirm", { source: 1 });
  // @ts-expect-error Unknown variable.
  t("restoreRevisionConfirm", { source: 1, head: 2, version: 3 });
  const extra = { source: 1, head: 2, version: 3 };
  // @ts-expect-error Unknown variables in an existing object.
  t("restoreRevisionConfirm", extra);
  // @ts-expect-error Revision IDs are numbers.
  t("restoreRevisionConfirm", { source: "1", head: 2 });
  // @ts-expect-error Plural selection requires a numeric count.
  t("editorWords", { count: "2" });
  // @ts-expect-error Use the plural base, never a raw form.
  t("editorWords_one", { count: 1 });
  // @ts-expect-error No count.
  t("editorWords");
  // @ts-expect-error No variables in this message.
  t("save", { title: "abc" });
}

const unknownKeys = { unknown: "Extra" } as const;
// @ts-expect-error Keys introduced by spreads are checked too.
partial({ save: "Speichern", ...unknownKeys });
// @ts-expect-error A partial entry should be omitted instead.
partial({ save: undefined });

export function checkDynamicCalls(
  t: WikiTranslate,
  flag: boolean,
  args: { count: number } | { count: number; coutn: number },
) {
  t(flag ? "expandPage" : "collapsePage", { title: "Page" });
  t(flag ? "editorWords" : "editorCharacters", { count: 2 });
  // @ts-expect-error The save label cannot accept count.
  t(flag ? "save" : "editorWords", { count: 2 });
  // @ts-expect-error A typo in just one branch is still an extra argument.
  t("editorWords", args);
  // @ts-expect-error The two alternatives need different variables.
  t(flag ? "expandPage" : "editorWords", { title: "Page", count: 2 });
}

const assembled = assembleLocale("en-US", {
  core: { save: "Save" },
  history: { restoreRevisionConfirm: "Restore {{source}} after {{head}}?" },
});
const literalSave: "Save" = assembled.save;
const literalRestore: "Restore {{source}} after {{head}}?" = assembled.restoreRevisionConfirm;
void [literalSave, literalRestore];
const assembledPartial = definePartialLocale(assembled);
assembledPartial({ restoreRevisionConfirm: "Après {{head}}, restaurer {{source}} ?" });
// @ts-expect-error Assembly preserves the required head variable.
assembledPartial({ restoreRevisionConfirm: "Restaurer {{source}} ?" });
// @ts-expect-error Assembly does not substitute version for head.
assembledPartial({ restoreRevisionConfirm: "Restaurer {{source}} après {{version}} ?" });
