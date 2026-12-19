export const cardKinds = ["task", "project", "page", "user"] as const;
export type CardKind = (typeof cardKinds)[number];
export type CardView = {
  visible: Record<string, boolean>;
  order: string[];
  lines: 0 | 2 | 3;
};
export type CardPreferences = Partial<CardView>;
export type CardDefault = { version: number; preferences: CardPreferences };
export type CardDefaults = Partial<Record<CardKind, CardDefault>>;
export type CustomField = { id: string; name: string; type: string };

const builtIn = {
  task: {
    number: true,
    person: true,
    status: true,
    priority: true,
    due: true,
    labels: true,
    sub: true,
    list: true,
    repeat: true,
    start: false,
    created: false,
    done: false,
  },
  project: { code: true, count: true, progress: true },
  page: { updated: true, revision: false, author: false, parent: false },
  user: { role: true, email: false },
} satisfies Record<CardKind, Record<string, boolean>>;

type BuiltInField = { [K in CardKind]: keyof (typeof builtIn)[K] }[CardKind];
export const isBuiltInField = (key: string): key is BuiltInField =>
  cardKinds.some((kind) => Object.hasOwn(builtIn[kind], key));

export const isCardKind = (value: unknown): value is CardKind => cardKinds.some((kind) => kind === value);
export const maxCardFields = 512;
export const customId = /^[a-zA-Z0-9_-]{1,256}$/;
function validField(kind: CardKind, key: string) {
  return (
    Object.hasOwn(builtIn[kind], key) || (kind === "task" && key.startsWith("custom:") && customId.test(key.slice(7)))
  );
}

export function isCardOrderField(kind: CardKind, key: unknown): key is string {
  return typeof key === "string" && key !== "done" && validField(kind, key);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && !!value && !Array.isArray(value);
}

export function isCardPreferences(kind: CardKind, value: unknown): value is CardPreferences {
  if (!record(value) || Object.keys(value).some((key) => !["visible", "lines", "order"].includes(key))) return false;
  const { visible, lines, order } = value;
  if (lines !== undefined && lines !== 0 && (kind === "user" || (lines !== 2 && lines !== 3))) return false;
  if (
    visible !== undefined &&
    (!record(visible) ||
      Object.keys(visible).length > maxCardFields ||
      Object.entries(visible).some(([key, on]) => !validField(kind, key) || typeof on !== "boolean"))
  )
    return false;
  return (
    order === undefined ||
    (Array.isArray(order) &&
      order.length <= maxCardFields &&
      new Set(order).size === order.length &&
      order.every((key) => isCardOrderField(kind, key)))
  );
}

export function defaultCardView(kind: CardKind, custom: CustomField[]): CardView {
  const visible: Record<string, boolean> = { ...builtIn[kind] };
  if (kind === "task")
    for (const { id } of custom) {
      if (customId.test(id)) visible[`custom:${id}`] = false;
    }
  return {
    visible,
    lines: 0,
    order: Object.keys(visible).filter((key) => key !== "done"),
  };
}

export function resolveCardView(
  kind: CardKind,
  custom: CustomField[],
  preferences: CardPreferences = {},
  inherited = defaultCardView(kind, custom),
): CardView {
  const visible = { ...inherited.visible };
  for (const [key, value] of Object.entries(preferences.visible ?? {})) {
    if (Object.hasOwn(visible, key)) visible[key] = value;
  }
  const keys = new Set(inherited.order);
  const first = (preferences.order ?? []).filter((key) => keys.delete(key));
  return {
    visible,
    lines: preferences.lines ?? inherited.lines,
    order: [...first, ...keys],
  };
}
