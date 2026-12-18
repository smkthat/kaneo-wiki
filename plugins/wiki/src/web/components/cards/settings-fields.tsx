import { Switch } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { RotateCcw } from "lucide-react";
import type { CardKind } from "../../../card-preferences.js";
import { WikiButton } from "../primitives.js";
import { descriptionLabel, fieldNames, hasOverrides, LinePicker, lineHint, ResetButton } from "./controls.js";
import { useCardDraft } from "../../hooks/use-card-draft.js";
import { SortableFields } from "./sortable.js";

type Settings = ReturnType<typeof useCardDraft>;
export function SettingsFields({
  kind,
  shared,
  settings,
  preview,
}: {
  kind: CardKind;
  shared: boolean;
  settings: Settings;
  preview: (order: string[] | null) => void;
}) {
  const t = useWikiT();
  const { model, view, change } = settings;
  const name = fieldNames(t, model.custom);
  const personal = hasOverrides(model, kind);
  function undo(key: string, field: string) {
    if (shared || !model.overridden(kind, key)) return null;
    const label = t("cardResetField", { field });
    return (
      <WikiButton
        type="button"
        variant="ghost"
        size="icon-xs"
        className="wiki-card-reset"
        aria-label={label}
        title={label}
        onClick={(event) => {
          const sibling = event.currentTarget.nextElementSibling;
          const target = sibling?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? sibling;
          change(key, undefined);
          if (target instanceof HTMLElement) target.focus({ preventScroll: true });
        }}
      >
        <RotateCcw aria-hidden="true" size={13} />
      </WikiButton>
    );
  }
  function field(key: string) {
    const label = name(key);
    const tip =
      key === "labels"
        ? "cardLabelsHint"
        : key === "done"
          ? "cardDoneHint"
          : key === "email"
            ? "cardEmailHint"
            : key.startsWith("custom:")
              ? "cardCustom"
              : null;
    return (
      <>
        <div className="wiki-card-label">
          {label}
          {tip ? <small>{t(tip)}</small> : null}
        </div>
        {undo(key, label)}
        <Switch aria-label={label} checked={view.visible[key]} onCheckedChange={(value) => change(key, value)} />
      </>
    );
  }
  const heading = t(descriptionLabel(kind));
  return (
    <>
      <div className="wiki-card-row wiki-card-section">
        <h2>{t("cardFields")}</h2>
        <ResetButton
          disabled={settings.customError || (shared ? settings.isDefault : !personal)}
          reset={settings.reset}
        />
      </div>
      {kind !== "user" ? (
        <div className="wiki-card-box wiki-card-field">
          <div className="wiki-card-label">
            {heading}
            <small>{t(lineHint[view.lines])}</small>
          </div>
          {undo("lines", heading)}
          <LinePicker value={view.lines} change={(value) => change("lines", value)} />
        </div>
      ) : null}
      {settings.customError ? (
        <ol className="wiki-card-box wiki-card-order" data-disabled="">
          {view.order.map((key) => (
            <li className="wiki-card-field" key={key}>
              {field(key)}
            </li>
          ))}
        </ol>
      ) : (
        <SortableFields
          order={view.order}
          name={name}
          preview={preview}
          commit={(next) => change("order", next)}
          reset={settings.resetOrder ? () => change("order", undefined) : undefined}
        >
          {field}
        </SortableFields>
      )}
      {kind === "task" ? (
        <>
          {model.custom.length > 0 ? <p className="wiki-card-note">{t("cardCustomHint")}</p> : null}
          <div className="wiki-card-box wiki-card-field wiki-card-done">{field("done")}</div>
        </>
      ) : null}
      {!shared ? <p className="wiki-card-note">{t(personal ? "cardResetHint" : "cardInherited")}</p> : null}
    </>
  );
}

export function SaveBar({ settings }: { settings: Settings }) {
  const t = useWikiT();
  const { dirty, pending, conflict, customError, failure } = settings;
  return (
    <div className="wiki-card-row wiki-card-save">
      {failure ? (
        <span role="alert">{t(failure)}</span>
      ) : (
        <small>{t(dirty ? "cardProjectHint" : "cardProjectSavedHint")}</small>
      )}
      {conflict || failure === "cardReloadFailed" ? (
        <WikiButton type="button" disabled={pending} onClick={settings.reload}>
          {t("cardReload")}
        </WikiButton>
      ) : null}
      <WikiButton type="button" disabled={pending || !dirty} onClick={settings.discard}>
        {t("cancel")}
      </WikiButton>
      <WikiButton type="button" primary disabled={pending || !dirty || conflict || customError} onClick={settings.save}>
        {t(pending ? "saving" : failure === "cardSaveFailed" ? "retry" : "save")}
      </WikiButton>
    </div>
  );
}
