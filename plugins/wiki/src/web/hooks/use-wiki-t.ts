import { useT } from "@kaneo/plugin-sdk/web";
import type { PlainKeys, Variables } from "../../shared/i18n/locale.js";
import type { translations } from "../translations.js";

type English = (typeof translations)["en-US"];
type Form = "one" | "few" | "many" | "other";
type Messages = {
  [K in keyof English as K extends `${infer Key}_${Form}` ? Key : K]: English[K];
};

type Numeric =
  | "count"
  | "source"
  | "head"
  | "total"
  | "number"
  | "revision"
  | "index"
  | "base"
  | "current"
  | "limit"
  | "completed"
  | "percent";
type Value<Key, Name> = [Key, Name] extends ["reviewDecision", "revision"]
  ? number | "—"
  : Name extends Numeric
    ? number
    : string;

type Values<Key extends keyof Messages> = {
  [Name in Variables<Messages[Key]>]: Value<Key, Name>;
};

export type WikiLabel = PlainKeys<English>;
export type WikiTranslate = <Key extends keyof Messages, Actual extends Values<Key> = Values<Key>>(
  key: Key,
  ...args: keyof Values<Key> extends never
    ? []
    : [values: Actual & Record<Exclude<keyof Actual, keyof Values<Key>>, never>]
) => string;

export function useWikiT(): WikiTranslate {
  return useT();
}
