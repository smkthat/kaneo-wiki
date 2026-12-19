import { assembleLocale } from "../shared/i18n/locale.js";
import { core } from "./core-translations.js";
import { cardTranslations } from "./components/cards/translations.js";
import { comparisonTranslations } from "./components/comparison/translations.js";
import { entityTranslations } from "../shared/document/entities/translations.js";
import { mediaTranslations } from "./components/editor/media/translations.js";
import { editorMessages, blockMessages } from "../shared/document/translations.js";
import { liveTranslations } from "./components/live/translations.js";
import { reviewTranslations } from "./components/review/translations.js";
import { labelTranslations } from "./components/tags/translations.js";

export const modules = {
  core,
  labelTranslations,
  cardTranslations,
  editorMessages,
  blockMessages,
  entityTranslations,
  mediaTranslations,
  liveTranslations,
  comparisonTranslations,
  reviewTranslations,
};

function messages<L extends keyof typeof core>(locale: L) {
  const fragments = Object.fromEntries(Object.entries(modules).map(([name, catalogs]) => [name, catalogs[locale]])) as {
    [Name in keyof typeof modules]: (typeof modules)[Name][L];
  };
  return assembleLocale(locale, fragments);
}

export const translations = {
  "en-US": messages("en-US"),
  "ru-RU": messages("ru-RU"),
};
