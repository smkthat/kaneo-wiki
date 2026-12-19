import { useWikiT, type WikiTranslate } from "../../hooks/use-wiki-t.js";
import { CircleDashed, EyeOff, FileText, PanelsTopLeft, RotateCcw, UserRound } from "lucide-react";
import {
  isBuiltInField,
  type CardKind,
  type CardView,
  type CustomField,
  cardKinds,
} from "../../../card-preferences.js";
import { WikiButton } from "../primitives.js";
import type { useCardPreferences } from "./preferences.js";

const kinds = {
  task: ["cardTasks", CircleDashed],
  project: ["cardProjects", PanelsTopLeft],
  page: ["pages", FileText],
  user: ["cardPeople", UserRound],
} as const;

export function KindPicker({ kind, select }: { kind: CardKind; select: (value: CardKind) => void }) {
  const t = useWikiT();
  return (
    <fieldset className="wiki-card-kinds" aria-label={t("cardKind")}>
      {cardKinds.map((value) => {
        const [label, Icon] = kinds[value];
        return (
          <WikiButton
            key={value}
            type="button"
            variant="ghost"
            aria-pressed={kind === value}
            onClick={() => select(value)}
          >
            <Icon aria-hidden="true" size={15} />
            {t(label)}
          </WikiButton>
        );
      })}
    </fieldset>
  );
}

export const descriptionLabel = (kind: CardKind) => (kind === "page" ? "cardExcerpt" : "cardDescription");
export const lineHint = {
  0: "cardHidden",
  2: "cardTwoHint",
  3: "cardThreeHint",
} as const;
const lineLabels = { 0: "cardHide", 2: "cardTwo", 3: "cardThree" } as const;

export function LinePicker({
  value,
  change,
}: {
  value: CardView["lines"];
  change: (lines: CardView["lines"]) => void;
}) {
  const t = useWikiT();
  return (
    <fieldset className="wiki-card-lines" aria-label={t("cardLines")}>
      {([0, 2, 3] as const).map((lines) => {
        const label = t(lineLabels[lines]);
        return (
          <WikiButton
            type="button"
            key={lines}
            variant="ghost"
            aria-pressed={value === lines}
            title={label}
            aria-label={label}
            onClick={() => change(lines)}
          >
            {lines === 0 ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 18 18"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              >
                <path d={lines === 2 ? "M2 6h14M2 12h10" : "M2 4h14M2 9h14M2 14h10"} />
              </svg>
            )}
          </WikiButton>
        );
      })}
    </fieldset>
  );
}

export function ResetButton({ disabled, reset }: { disabled: boolean; reset: () => void }) {
  const t = useWikiT();
  return (
    <WikiButton type="button" size="xs" variant="ghost" className="wiki-card-reset" disabled={disabled} onClick={reset}>
      <RotateCcw aria-hidden="true" size={13} />
      {t("cardReset")}
    </WikiButton>
  );
}

export function fieldNames(t: WikiTranslate, custom: CustomField[]) {
  const names = new Map(custom.map(({ id, name }) => [`custom:${id}`, name]));
  return (key: string) => (isBuiltInField(key) ? t(`cardField_${key}`) : names.get(key) || t("cardCustom"));
}

type Preferences = ReturnType<typeof useCardPreferences>;
export function hasOverrides(model: Preferences, kind: CardKind) {
  return ["lines", "order", ...Object.keys(model.views[kind].visible)].some((key) => model.overridden(kind, key));
}

export function FieldWarning({ model }: { model: Preferences }) {
  const t = useWikiT();
  return (
    <p className="wiki-feedback" role="alert">
      {t("cardCustomError")}
      <WikiButton type="button" size="xs" onClick={() => void model.reload().catch(() => undefined)}>
        {t("retry")}
      </WikiButton>
    </p>
  );
}
