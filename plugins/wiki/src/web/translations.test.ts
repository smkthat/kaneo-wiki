/** Check locale completeness, syntax and interpolation parity. */
import { isDeepStrictEqual } from "node:util";
import { assembleLocale, definePartialLocale, pluralForms } from "../shared/i18n/locale.js";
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

function assemblyMatches(catalogs: Record<string, string>[], messages: Record<string, string>) {
  return isDeepStrictEqual(Object.assign({}, ...catalogs), messages);
}

function invalidPlurals(catalog: Record<string, string>) {
  const groups = new Set<string>();
  for (const key of Object.keys(catalog)) {
    const suffix = pluralForms.find((form) => key.endsWith(`_${form}`));
    if (suffix) groups.add(key.slice(0, -suffix.length - 1));
  }
  const errors: string[] = [];
  for (const group of groups) {
    if (Object.hasOwn(catalog, group)) errors.push(group);
    for (const form of pluralForms) {
      const key = `${group}_${form}`;
      if (!Object.hasOwn(catalog, key)) errors.push(key);
    }
  }
  return errors;
}

function canonicalLocale(tag: string) {
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    return undefined;
  }
}

// Kaneo normalizes supported locale IDs before registering the bundles.
function invalidLocaleIds(ids: string[]) {
  const seen = new Set<string>();
  return ids.filter((id) => {
    const normalized = canonicalLocale(id);
    if (!normalized || seen.has(normalized)) return true;
    seen.add(normalized);
    return false;
  });
}

/** Report unmatched translation keys and malformed localized messages. */
function invalidMessages(catalog: Record<string, string>) {
  const en: Record<string, string> = translations["en-US"];
  const parameters = (message: string) =>
    message
      .match(/{{\w+}}/g)
      ?.sort()
      .join() ?? "";
  return Object.keys(catalog).filter((key) => {
    const value = catalog[key];
    const reference = en[key];
    return (
      !Object.hasOwn(en, key) ||
      reference === undefined ||
      !value?.trim() ||
      (key === "locale" && !canonicalLocale(value)) ||
      /[{}]/.test(value.replace(/{{\w+}}/g, "")) ||
      parameters(value) !== parameters(reference)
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
    expect(assemblyMatches(catalogs, translations[locale])).toBe(true);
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

it("requires complete plural groups without ambiguous base messages", () => {
  const forms = { items_one: "An item", items_few: "Items", items_many: "Items", items_other: "Items" };
  expect(invalidPlurals(forms)).toEqual([]);
  expect(invalidPlurals({ items_one: "Item", items_few: "Items", items_many: "Items" })).toEqual(["items_other"]);
  expect(invalidPlurals({ ...forms, items: "Item" })).toEqual(["items"]);
  for (const locale of ["en-US", "ru-RU"] as const) {
    expect(invalidPlurals(translations[locale])).toEqual([]);
  }
});

it("rejects unmatched braces and malformed placeholders", () => {
  expect(invalidMessages({ unlinkAttachment: "Test {{filename}}}", save: "Enregistrer {oops}" })).toEqual([
    "unlinkAttachment",
    "save",
  ]);
});

it("catches invalid tags before the browser formats dates", () => {
  expect(invalidMessages({ locale: "fr_FR" })).toEqual(["locale"]);
});

it("detects overwrites even when the keys stay the same", () => {
  expect(assemblyMatches([{ save: "Save" }], { save: "Overwrite" })).toBe(false);
});

it("rejects duplicate and invalid locale identifiers before host registration", () => {
  expect(invalidLocaleIds(["en-US", "ru-RU", "ru-ru"])).toEqual(["ru-ru"]);
  expect(invalidLocaleIds(["en-US", "fr_FR"])).toEqual(["fr_FR"]);
  expect(invalidLocaleIds(["en-US", "en-GB", "ru-RU", "fr-FR"])).toEqual([]);
  expect(invalidLocaleIds(Object.keys(translations))).toEqual([]);
});

it.each(["Sauvegarder", "Enregistrer"])("rejects partial locale collisions with value %s", (save) => {
  const partial = definePartialLocale(translations["en-US"]);
  const fragments = {
    coreFrench: partial({ save: "Enregistrer" }),
    editorFrench: partial({ save }),
  };
  expect(() => assembleLocale("fr-FR", fragments)).toThrow(
    'Duplicate translation key "save" for locale "fr-FR" in modules "coreFrench" and "editorFrench"',
  );
});

it("assembles distinct partial modules before English fallback", () => {
  const registered = Object.keys(translations);
  const partial = definePartialLocale(translations["en-US"]);
  const french = assembleLocale("fr-FR", {
    coreFrench: partial({ locale: "fr-FR", save: "Enregistrer" }),
    editorFrench: partial({ cancel: "Annuler" }),
  });
  expect(french).toEqual({ locale: "fr-FR", save: "Enregistrer", cancel: "Annuler" });
  const t = translator("fr-FR", french);
  expect(t("save")).toBe("Enregistrer");
  expect(t("cancel")).toBe("Annuler");
  expect(t("unlinkDocument", { title: "Alpha" })).toBe("Unlink Alpha");
  expect(t("editorWords", { count: 2 })).toBe("2 words");
  expect(Object.keys(translations)).toEqual(registered);
  expect(assembleLocale("de-DE", { coreGerman: { save: "Speichern" } })).toEqual({ save: "Speichern" });
});

it("checks only own keys and retains keys that match object prototype names", () => {
  const inherited = Object.create({ save: "Inherited" }) as { cancel: string };
  inherited.cancel = "Cancel";
  expect(assembleLocale("fr-FR", { inherited, own: { save: "Enregistrer", toString: "Text" } })).toEqual({
    cancel: "Cancel",
    save: "Enregistrer",
    toString: "Text",
  });
});
