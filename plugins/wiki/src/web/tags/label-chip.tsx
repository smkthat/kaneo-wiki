import "./labels.css";

// Adapt the pilot board tokens locally. External callers only provide a color.
const labelTones = new Map([
  ["gray", "stone-500"],
  ["dark-gray", "slate-500"],
  ["purple", "violet-500"],
  ["teal", "emerald-600"],
  ["green", "green-600"],
  ["yellow", "amber-600"],
  ["orange", "orange-600"],
  ["pink", "rose-600"],
  ["red", "red-600"],
  ["blue", "blue-600"],
  ["sky", "sky-500"],
  ["cyan", "cyan-600"],
  ["fuchsia", "fuchsia-600"],
]);

export function labelColor(color: string) {
  const tone = labelTones.get(color);
  if (tone) return `var(--color-${tone}, var(--muted-foreground))`;
  if (
    /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(color) ||
    (typeof CSS !== "undefined" && CSS.supports?.("color", color))
  )
    return color;
  return "var(--muted-foreground)";
}

export function LabelChip({ name, color }: { name: string; color?: string }) {
  return (
    <span className="wiki-label-chip" title={name}>
      <i aria-hidden="true" style={{ backgroundColor: labelColor(color ?? "gray") }} />
      <span>{name}</span>
    </span>
  );
}
