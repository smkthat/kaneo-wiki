import type { TranslateFunction } from "@kaneo/plugin-sdk/web";
import { translations } from "../src/web/translations.js";

// Mirror per-key host fallback.
export function translator(locale: string, messages: Record<string, string>): TranslateFunction {
  const rules = new Intl.PluralRules(locale);
  const fallback: Record<string, string> = translations["en-US"];
  const english = new Intl.PluralRules("en-US");
  return (key, options = {}) => {
    const lookup = (catalog: Record<string, string>, plurals: Intl.PluralRules) =>
      (typeof options.count === "number" ? catalog[`${key}_${plurals.select(options.count)}`] : undefined) ??
      catalog[key];
    const value = lookup(messages, rules) ?? lookup(fallback, english);
    if (typeof value !== "string") return key;
    return value.replace(/{{(\w+)}}/g, (token, name) =>
      Object.hasOwn(options, name) ? String(options[name] ?? "") : token,
    );
  };
}

const translators = {
  "en-US": translator("en-US", translations["en-US"]),
  "ru-RU": translator("ru-RU", translations["ru-RU"]),
};
export function translate(locale: keyof typeof translators) {
  return translators[locale];
}
