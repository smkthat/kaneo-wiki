import { Popover } from "@base-ui/react/popover";
import { ChevronDown, ChevronsUp, ChevronUp, CircleAlert, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { LabelChip, labelColor } from "../../tags/label-chip.js";

function localAvatar(value?: string) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function CardAvatar({ name, image }: { name: string; image?: string }) {
  const src = localAvatar(image);
  const [failed, setFailed] = useState<string | null>(null);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("");
  return (
    <span aria-hidden="true" className="wiki-entity-initials">
      {src && failed !== src ? <img alt="" src={src} onError={() => setFailed(src)} /> : initials.toUpperCase()}
    </span>
  );
}

const priorities = new Map([
  ["low", { icon: ChevronDown, filled: 1 }],
  ["medium", { icon: ChevronUp, filled: 2 }],
  ["high", { icon: ChevronsUp, filled: 3 }],
  ["urgent", { icon: CircleAlert, filled: 3 }],
]);

export function PriorityChip({
  priority,
  label,
  style,
}: {
  priority: string;
  label: string;
  style: "marks" | "classic";
}) {
  const level = priorities.get(priority);
  if (!level) return null;
  const Icon = level.icon;
  return (
    <span
      className="wiki-entity-chip wiki-entity-priority"
      title={label}
      data-priority-style={style}
      style={{ color: `var(--priority-${priority}, var(--muted-foreground))` }}
    >
      <span className="wiki-visually-hidden">{label}</span>
      {style === "classic" ? (
        <Icon aria-hidden="true" size={14} />
      ) : (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
          {[3, 7, 11].map((x, i) => (
            <g key={x} color={i < level.filled ? "currentColor" : "var(--priority-bar-empty, var(--border))"}>
              <path d={`M${x} 2.5v5.5`} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <circle cx={x} cy="11" r="1" fill="currentColor" />
            </g>
          ))}
        </svg>
      )}
    </span>
  );
}

export type ChipProps = {
  text?: string;
  label?: string;
  color?: string;
  icon?: LucideIcon;
};

export function Chip({ text, label, color, icon: Icon }: ChipProps) {
  return (
    <span className="wiki-entity-chip" title={label ?? text}>
      {label && <span className="wiki-visually-hidden">{label}</span>}
      {Icon && <Icon aria-hidden="true" size={12} />}
      {color !== undefined && <span className="wiki-entity-dot" style={{ backgroundColor: labelColor(color) }} />}
      {text && (
        <span aria-hidden={label ? true : undefined} className="wiki-entity-chip-text">
          {text}
        </span>
      )}
    </span>
  );
}

export type GroupEntry = ChipProps & { id: string; expanded: string };

export function groupChips(entries: GroupEntry[], title: string, labels = false) {
  const more = entries.slice(2);
  return entries.slice(0, 2).map((entry, index) => {
    const chip = labels ? (
      <LabelChip key={entry.id} name={entry.text ?? ""} color={entry.color} />
    ) : (
      <Chip key={entry.id} {...entry} />
    );
    if (index !== 1 || !more.length) return chip;
    return (
      <span key={entry.id} className="wiki-entity-tail">
        {chip}
        <Popover.Root>
          <Popover.Trigger type="button" className="wiki-entity-chip wiki-entity-more" aria-label={title} title={title}>
            +{more.length}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner align="start" sideOffset={4} className="wiki-entity-positioner">
              <Popover.Popup className="wiki-entity-overflow">
                <Popover.Title>{title}</Popover.Title>
                <ul>
                  {more.map((row) => (
                    <li key={row.id}>
                      {labels ? (
                        <LabelChip name={row.expanded} color={row.color} />
                      ) : (
                        <Chip color={row.color} icon={row.icon} text={row.expanded} />
                      )}
                    </li>
                  ))}
                </ul>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </span>
    );
  });
}
