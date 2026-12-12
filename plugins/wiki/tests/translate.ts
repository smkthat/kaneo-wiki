import type { TranslateFunction } from "@kaneo/plugin-sdk/web";
import { translations } from "../src/web/translations.js";

// Stand in for the host's namespace lookup in component tests.
function translator(locale: keyof typeof translations): TranslateFunction {
	const messages: Record<string, string> = translations[locale];
	const rules = new Intl.PluralRules(locale);
	return (key, options = {}) => {
		const plural =
			typeof options.count === "number"
				? messages[`${key}_${rules.select(options.count)}`]
				: undefined;
		const value = plural ?? messages[key];
		if (typeof value !== "string")
			throw new Error(`Unknown Wiki translation: ${key}`);
		return value.replace(/{{(\w+)}}/g, (_, name) =>
			String(options[name] ?? ""),
		);
	};
}

const translators = {
	"en-US": translator("en-US"),
	"ru-RU": translator("ru-RU"),
};
export function translate(locale: keyof typeof translators) {
	return translators[locale];
}
