import { describe, expect, it } from "vitest";
import { translations } from "../src/web/translations.js";
import { translate } from "./translate.js";

describe("Wiki host translations", () => {
  it("has the same populated keys and interpolation variables in both languages", () => {
    const en = translations["en-US"];
    const ru = translations["ru-RU"];
    const parameters = (message: string) => message.match(/{{\w+}}/g)?.sort() ?? [];
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(en[key].trim(), key).not.toBe("");
      expect(ru[key].trim(), key).not.toBe("");
      expect(parameters(ru[key]), key).toEqual(parameters(en[key]));
    }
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
