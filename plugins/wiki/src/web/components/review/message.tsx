/** Render and compose review messages with keyboard-accessible member mentions. */
import { Button, Textarea } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { AtSign } from "lucide-react";
import { useId, useRef, useState } from "react";
import { insertMention, type Member, mentionParts, queryMention } from "./mentions.js";

export function Message({ body, names }: { body: string; names: Map<string, string> }) {
  const t = useWikiT();
  return (
    <p className="wiki-review-message">
      {mentionParts(body, names).map((part, i) =>
        typeof part === "string" ? (
          part
        ) : (
          <strong key={part.id + String(i)}>@{part.name || t("reviewUnavailableMember")}</strong>
        ),
      )}
    </p>
  );
}

/** Keep mention navigation within the available results and submit only on an explicit shortcut. */
export function MessageField({
  label,
  value,
  onChange,
  names,
  onSubmit,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  names: Map<string, string>;
  onSubmit?: () => void;
}) {
  const t = useWikiT();
  const wrap = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [hover, select] = useState(0);
  const id = useId();
  const query = caret === null ? null : queryMention(value, caret);
  const options = query
    ? [...names]
        .filter(([id, name]) => /^[\w-]{1,256}$/.test(id) && name.toLowerCase().includes(query.term.toLowerCase()))
        .map(([id, name]) => ({ id, name }))
        .slice(0, 8)
    : [];
  const index = Math.min(hover, options.length - 1);
  const active = options[index];
  function change(body: string, caret: number | null) {
    onChange(body);
    setCaret(caret);
    select(0);
  }
  function focus(pos: number) {
    requestAnimationFrame(() => {
      const field = wrap.current?.querySelector("textarea");
      field?.focus();
      field?.setSelectionRange(pos, pos);
    });
  }
  function add(user: Member) {
    if (!query) return;
    const result = insertMention(value, query, user);
    if (result.body.length > 4000) return;
    change(result.body, null);
    focus(result.caret);
  }
  return (
    <div ref={wrap} className="wiki-review-field">
      <Textarea
        value={value}
        aria-label={label}
        placeholder={label}
        maxLength={4000}
        rows={3}
        aria-controls={options.length ? id : undefined}
        aria-activedescendant={active ? `${id}-${index}` : undefined}
        onChange={(event) => change(event.currentTarget.value, event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (active) {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setCaret(null);
              return;
            }
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              select((index + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length);
              return;
            }
            if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
              event.preventDefault();
              add(active);
              return;
            }
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            if (value.trim()) onSubmit?.();
          }
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
      />
      {options.length > 0 && (
        <div id={id} role="listbox" aria-label={t("reviewMention")}>
          {options.map((user, i) => (
            <button
              key={user.id}
              type="button"
              role="option"
              aria-selected={i === index}
              id={`${id}-${i}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(user)}
            >
              {user.name}
            </button>
          ))}
        </div>
      )}
      <Button
        aria-label={t("reviewMention")}
        title={t("reviewMention")}
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!names.size || value.length > 3998}
        onClick={() => {
          const field = wrap.current?.querySelector("textarea");
          const pos = field?.selectionStart ?? value.length;
          const prefix = value.slice(0, pos);
          const start = prefix + (prefix && !/\s$/.test(prefix) ? " @" : "@");
          change(start + value.slice(field?.selectionEnd ?? pos), start.length);
          focus(start.length);
        }}
      >
        <AtSign size={15} />
      </Button>
    </div>
  );
}

const bylineFormats = new Map<string, Intl.DateTimeFormat>();
function bylineFormat(locale: string) {
  let format = bylineFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    bylineFormats.set(locale, format);
  }
  return format;
}

export function Byline({
  authorId,
  createdAt,
  names,
}: {
  authorId: string;
  createdAt: string;
  names: Map<string, string>;
}) {
  const t = useWikiT();
  const locale = t("locale");
  const date = new Date(createdAt);
  return (
    <span className="wiki-review-by">
      <b>{names.get(authorId) || t("reviewUnknownAuthor")}</b>{" "}
      <time dateTime={createdAt} title={date.toLocaleString(locale)}>
        {bylineFormat(locale).format(date)}
      </time>
    </span>
  );
}
