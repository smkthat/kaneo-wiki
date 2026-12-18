import { definePartialLocale } from "../shared/i18n/locale.js";
import { describe, expect, it } from "vitest";
import { modules, translations } from "./translations.js";
import { translate, translator } from "../../tests/translate.js";

function duplicateKeys(catalogs: Record<string, string>[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of catalogs.flatMap((catalog) => Object.keys(catalog))) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates];
}

function invalidMessages(catalog: Record<string, string>) {
  const en: Record<string, string> = translations["en-US"];
  const parameters = (message: string) =>
    message
      .match(/{{\w+}}/g)
      ?.sort()
      .join() ?? "";
  return Object.keys(catalog).filter((key) => {
    const value = catalog[key];
    return (
      !Object.hasOwn(en, key) ||
      !value?.trim() ||
      /{{|}}/.test(value.replace(/{{\w+}}/g, "")) ||
      parameters(value) !== parameters(en[key])
    );
  });
}

describe("Wiki host translations", () => {
  it("requires complete Russian coverage before host fallback", () => {
    expect(Object.keys(translations["ru-RU"]).sort()).toEqual(Object.keys(translations["en-US"]).sort());
  });

  it("keeps dynamic page labels unchanged and translates each host contribution", () => {
    const title = "Review {{task}} / alpha & beta";
    for (const locale of ["en-US", "ru-RU"] as const) {
      const t = translate(locale);
      expect(t("locale")).toBe(locale);
      expect(t("expandPage", { title })).toContain(title);
    }
    for (const key of ["wiki", "linkedPages", "openWiki", "editPage", "liveSaved", "reviewTitle"]) {
      expect(translate("ru-RU")(key)).not.toBe(translate("en-US")(key));
    }
  });
});

it("falls back per key in a partial locale while preserving translated strings", () => {
  const partial = definePartialLocale(translations["en-US"])({ save: "Speichern" });
  const t = translator("de-DE", partial);
  expect(t("save")).toBe("Speichern");
  expect(t("unlinkDocument", { title: "Alpha" })).toBe("Unlink Alpha");
  expect(t("editorWords", { count: 2 })).toBe("2 words");
  expect(translator("ru-RU", {})("editorWords", { count: 1 })).toBe("1 word");
  expect(translator("ru-RU", { save: "" })("save")).toBe("");
  expect(translator("ru-RU", { unlinkDocument: "Удалить?" })("unlinkDocument", { title: "Alpha" })).toBe("Удалить?");
});

it("reports collisions before a module can overwrite another message", () => {
  expect(duplicateKeys([{ save: "Save" }, { save: "Store" }])).toEqual(["save"]);
  for (const locale of ["en-US", "ru-RU"] as const) {
    const catalogs = Object.values(modules).map((group) => group[locale]);
    expect(duplicateKeys(catalogs)).toEqual([]);
    expect(Object.keys(translations[locale]).sort()).toEqual(
      catalogs.flatMap((catalog) => Object.keys(catalog)).sort(),
    );
  }
});

it("preserves plural selection and matches host behavior for missing variables", () => {
  const t = translator("ru-RU", { editorWords_one: "{{count}} слово" });
  expect(t("editorWords", { count: 1 })).toBe("1 слово");
  expect(t("editorWords", { count: 2 })).toBe("2 words");
  expect(t("unlinkDocument")).toBe("Unlink {{title}}");
  expect(t("unlinkDocument", { title: undefined })).toBe("Unlink ");
  expect(t("unknown")).toBe("unknown");
});

it("validates partial messages before falling back to English", () => {
  expect(invalidMessages({ save: "Speichern" })).toEqual([]);
  expect(invalidMessages({ save: " ", unlinkDocument: "Entfernen", unknown: "Unbekannt" })).toEqual([
    "save",
    "unlinkDocument",
    "unknown",
  ]);
  expect(invalidMessages({ save: "Save {{oops", unlinkDocument: "Unlink {{wrong}}" })).toEqual([
    "save",
    "unlinkDocument",
  ]);
  for (const [language, catalog] of Object.entries(translations)) {
    expect({ [language]: invalidMessages(catalog) }).toEqual({ [language]: [] });
  }
});

it("selects Russian plural forms by count", () => {
  const t = translate("ru-RU");
  expect([1, 2, 5, 21, 1.5].map((count) => t("editorWords", { count }))).toEqual([
    "1 слово",
    "2 слова",
    "5 слов",
    "21 слово",
    "1.5 слова",
  ]);
});
