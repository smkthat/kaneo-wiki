import { useT } from "@kaneo/plugin-sdk/web";
import type { PlainKeys, PluralBase, Variables } from "../../shared/i18n/locale.js";
import type { translations } from "../translations.js";

type English = (typeof translations)["en-US"];
type PluralKey = PluralBase<keyof English>;
type Messages = {
  [K in keyof English as PluralBase<K> extends never ? K : PluralBase<K>]: English[K];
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

// The host needs count to select a form even when its text omits the number.
type Values<Key extends keyof Messages> = {
  [Name in Variables<Messages[Key]> | (Key extends PluralKey ? "count" : never)]: Value<Key, Name>;
};

// A dynamic key must accept every supplied argument in every branch.
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type SharedParams<K extends keyof Messages> = keyof (K extends unknown ? Values<K> : never);

export type WikiLabel = PlainKeys<English>;
export type WikiTranslate = <Key extends keyof Messages, Actual extends Values<Key> = Values<Key>>(
  key: Key,
  ...args: keyof Values<Key> extends never
    ? []
    : [values: Actual & Record<Exclude<KeysOfUnion<Actual>, SharedParams<Key>>, never>]
) => string;

export function useWikiT(): WikiTranslate {
  return useT();
}
