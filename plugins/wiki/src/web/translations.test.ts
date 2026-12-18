import { describe, expect, it } from "vitest";
import { translations } from "./translations.js";
import { translate } from "../../tests/translate.js";

describe("Wiki host translations", () => {
  it("has the same populated keys and interpolation variables in both languages", () => {
    const en = translations["en-US"];
    const ru = translations["ru-RU"];
    const parameters = (message: string) => message.match(/{{\w+}}/g)?.sort() ?? [];
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const catalog of [en, ru]) {
      expect(Object.entries(catalog).filter(([, message]) => !message.trim())).toEqual([]);
    }
    const placeholders = (catalog: Record<string, string>) =>
      Object.fromEntries(Object.entries(catalog).map(([key, message]) => [key, parameters(message)]));
    expect(placeholders(ru)).toEqual(placeholders(en));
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
