type Catalog = Readonly<Record<string, string>>;

export type Variables<S extends string> = S extends `${string}{{${infer Name}}}${infer Tail}`
  ? Name | Variables<Tail>
  : never;

export const pluralForms = ["one", "few", "many", "other"] as const;
export type PluralBase<Key> = Key extends `${infer Base}_${(typeof pluralForms)[number]}` ? Base : never;

export type PlainKeys<C extends Catalog> = {
  [K in keyof C]: [Variables<C[K]> | PluralBase<K>] extends [never] ? K : never;
}[keyof C];

type Space = " " | "\n" | "\r" | "\t";
type Blank<S extends string> = S extends "" ? true : S extends `${Space}${infer Tail}` ? Blank<Tail> : false;

type CheckMessage<Original extends string, Local extends string> =
  Blank<Local> extends true
    ? { error: "Empty translation" }
    : [Variables<Original>, Variables<Local>] extends [Variables<Local>, Variables<Original>]
      ? Local
      : {
          missing: Exclude<Variables<Original>, Variables<Local>>;
          unexpected: Exclude<Variables<Local>, Variables<Original>>;
        };

type Checked<Base extends Catalog, Local> = {
  [K in keyof Local]: K extends keyof Base
    ? Local[K] extends string
      ? CheckMessage<Base[K], Local[K]>
      : never
    : never;
};

// Capture literal values before widening to the SDK resource type.
export function defineLocale<const Base extends Catalog>(_base: Base) {
  return <const Local extends Partial<Record<keyof Base, string>>>(
    messages: Local & Record<keyof Base, string> & Checked<Base, Local>,
  ): Local => messages;
}

export function definePartialLocale<const Base extends Catalog>(_base: Base) {
  return <const Local extends Partial<Record<keyof Base, string>>>(messages: Local & Checked<Base, Local>): Local =>
    messages;
}

type Intersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (
  value: infer Result,
) => void
  ? Result
  : never;

type Assembled<Fragments extends Record<string, Catalog>> = {
  [Key in keyof Intersection<Fragments[keyof Fragments]>]: Intersection<Fragments[keyof Fragments]>[Key];
};

// Check original fragments before merging so even identical values cannot hide a collision.
export function assembleLocale<const Fragments extends Record<string, Catalog>>(
  locale: string,
  fragments: Fragments,
): Assembled<Fragments> {
  const owners = new Map<string, string>();
  const entries: [string, string][] = [];
  for (const [module, catalog] of Object.entries(fragments)) {
    for (const [key, value] of Object.entries(catalog)) {
      const previous = owners.get(key);
      if (previous !== undefined) {
        throw new Error(
          `Duplicate translation key "${key}" for locale "${locale}" in modules "${previous}" and "${module}"`,
        );
      }
      owners.set(key, module);
      entries.push([key, value]);
    }
  }
  return Object.fromEntries(entries) as Assembled<Fragments>;
}
