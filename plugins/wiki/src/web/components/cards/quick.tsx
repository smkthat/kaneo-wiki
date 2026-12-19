import { Popover } from "@base-ui/react/popover";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ArrowUpRight, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CardKind } from "../../../card-preferences.js";
import { LoadState, WikiButton } from "../primitives.js";
import { CardPreview } from "../editor/entities/card-preview.js";
import {
  descriptionLabel,
  FieldWarning,
  fieldNames,
  hasOverrides,
  KindPicker,
  LinePicker,
  ResetButton,
} from "./controls.js";
import { useCardPreferences } from "./preferences.js";

type QuickProps = { onSettings: (kind: CardKind) => void };

export function CardQuickMenu({ onSettings }: QuickProps) {
  const t = useWikiT();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(width <= 760px)");
    if (!query) return;
    const update = () => setSheet(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [kind, setKind] = useState<CardKind>("task");
  const openingSettings = useRef(false);
  const label = t("cardDisplay");
  return (
    <Popover.Root
      modal
      open={open}
      onOpenChange={(next) => {
        openingSettings.current = false;
        setOpen(next);
      }}
    >
      <Popover.Trigger
        render={
          <WikiButton
            data-wiki-card-menu=""
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={label}
            title={label}
          />
        }
      >
        <SlidersHorizontal aria-hidden="true" size={16} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Backdrop className="wiki-card-quick-backdrop" />
        <Popover.Positioner
          style={
            sheet
              ? {
                  position: "fixed",
                  left: 0,
                  right: 0,
                  top: "auto",
                  bottom: 0,
                  transform: "none",
                  width: "100%",
                }
              : undefined
          }
          align="end"
          sideOffset={6}
          collisionPadding={10}
          className="wiki-card-quick-position"
        >
          <Popover.Popup className="wiki-card-quick" finalFocus={() => !openingSettings.current}>
            <div className="wiki-card-row">
              <Popover.Title>{label}</Popover.Title>
              <small>{t("cardPersonalOnly")}</small>
              <Popover.Close
                render={<WikiButton type="button" size="icon-xs" variant="ghost" aria-label={t("close")} />}
              >
                <X aria-hidden="true" size={15} />
              </Popover.Close>
            </div>
            <KindPicker kind={kind} select={setKind} />
            <QuickFields
              kind={kind}
              onSettings={(value) => {
                openingSettings.current = true;
                setOpen(false);
                onSettings(value);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function QuickFields({ kind, onSettings }: QuickProps & { kind: CardKind }) {
  const t = useWikiT();
  const model = useCardPreferences(true);
  if (model.loading || model.error)
    return <LoadState error={model.error} retry={() => void model.reload().catch(() => undefined)} />;
  const view = model.views[kind];
  const name = fieldNames(t, model.custom);
  const regular = view.order.filter((field) => !field.startsWith("custom:"));
  if (kind === "task") regular.push("done");
  const custom = view.order.filter((field) => field.startsWith("custom:"));
  function chips(label: string, fields: string[]) {
    return (
      <fieldset className="wiki-card-choices" aria-label={label}>
        <small>{label}</small>
        {fields.map((field) => (
          <WikiButton
            key={field}
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={view.visible[field]}
            onClick={() => model.change(kind, field, !view.visible[field])}
          >
            {name(field)}
          </WikiButton>
        ))}
      </fieldset>
    );
  }
  return (
    <>
      {!model.persistent ? (
        <p className="wiki-feedback" role="status">
          {t("cardNoStorage")}
        </p>
      ) : null}
      {kind !== "user" ? (
        <div className="wiki-card-row wiki-card-quick-lines">
          {t(descriptionLabel(kind))}
          <LinePicker value={view.lines} change={(lines) => model.change(kind, "lines", lines)} />
        </div>
      ) : null}
      <hr />
      {chips(t("cardFields"), regular)}
      {kind === "task" && model.customError ? <FieldWarning model={model} /> : null}
      {custom.length ? chips(t("cardCustomFields"), custom) : null}
      <details className="wiki-card-quick-preview">
        <summary>{t("cardPreview")}</summary>
        <CardPreview kind={kind} view={view} completed={false} />
      </details>
      <hr />
      <div className="wiki-card-row wiki-card-quick-footer">
        <ResetButton
          disabled={(kind === "task" && model.customError) || !hasOverrides(model, kind)}
          reset={() => model.reset(kind)}
        />
        <WikiButton type="button" onClick={() => onSettings(kind)}>
          {t("cardAll")}
          <ArrowUpRight aria-hidden="true" size={14} />
        </WikiButton>
      </div>
    </>
  );
}
