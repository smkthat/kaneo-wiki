import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Collapsible } from "@base-ui/react/collapsible";
import { Select } from "@base-ui/react/select";
import { Button, Label, Spinner } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../hooks/use-wiki-t.js";
import { Check, ChevronDown, ChevronsUpDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import "../wiki-panel.css";

export function WikiSelect<Value extends string>({
  label,
  ariaLabel,
  hideLabel,
  compact,
  placeholder,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  ariaLabel?: string;
  hideLabel?: boolean;
  compact?: boolean;
  placeholder?: string;
  options: readonly { value: Value; label: string }[];
  value: Value | null;
  disabled?: boolean;
  onChange: (value: Value | null) => void;
}) {
  const id = useId();
  return (
    <div className="wiki-panel-field">
      {!hideLabel && <Label htmlFor={id}>{label}</Label>}
      <Select.Root<Value> disabled={disabled} items={options} onValueChange={onChange} value={value}>
        <Select.Trigger
          aria-label={ariaLabel ?? (hideLabel ? label : undefined)}
          className="wiki-panel-select-trigger"
          data-compact={compact || undefined}
          id={id}
          type="button"
        >
          <Select.Value
            className="wiki-panel-select-value"
            data-empty={value === null ? "" : undefined}
            placeholder={placeholder}
          />
          <Select.Icon>
            <ChevronsUpDown aria-hidden="true" size={16} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner
            align="start"
            alignItemWithTrigger={false}
            className="wiki-panel-select-positioner"
            sideOffset={4}
          >
            <Select.Popup className="wiki-panel-select-popup" data-compact={compact || undefined}>
              <Select.List className="wiki-panel-select-list">
                {options.map(({ value, label }) => (
                  <Select.Item className="wiki-panel-select-item" key={value} value={value}>
                    <Select.ItemIndicator>
                      <Check aria-hidden="true" size={16} />
                    </Select.ItemIndicator>
                    <Select.ItemText>{label}</Select.ItemText>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

export function WikiDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Collapsible.Root className="wiki-panel-disclosure">
      <Collapsible.Trigger className="wiki-panel-disclosure-trigger" render={<Button size="sm" variant="ghost" />}>
        <ChevronDown aria-hidden="true" />
        {label}
      </Collapsible.Trigger>
      <Collapsible.Panel className="wiki-panel-disclosure-panel">
        <div className="wiki-panel-disclosure-body">{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

export function WikiConfirm({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  pending,
  error,
  destructive,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  onConfirm: () => void;
  pending?: boolean;
  error?: string;
  destructive?: boolean;
  returnFocus?: HTMLElement | null;
}) {
  const t = useWikiT();
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) trigger.current = returnFocus ?? null;
  }, [open, returnFocus]);
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="wiki-panel-dialog-backdrop" />
        <AlertDialog.Viewport className="wiki-panel-dialog-viewport">
          <AlertDialog.Popup
            className="wiki-panel-dialog-popup wiki-panel-alert"
            finalFocus={() => (trigger.current?.isConnected ? trigger.current : true)}
            initialFocus={() => popup.current?.querySelector<HTMLButtonElement>("[data-wiki-cancel]")}
            ref={popup}
          >
            <div className="wiki-panel-dialog-header">
              <AlertDialog.Title className="wiki-panel-dialog-title">{title}</AlertDialog.Title>
              {description ? (
                <AlertDialog.Description className="wiki-panel-dialog-description">
                  {description}
                </AlertDialog.Description>
              ) : null}
              {error ? (
                <p className="wiki-panel-error" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <div className="wiki-panel-dialog-footer">
              <Button
                data-wiki-cancel=""
                disabled={pending}
                onClick={() => onOpenChange(false)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("cancel")}
              </Button>
              <Button
                disabled={pending}
                onClick={onConfirm}
                size="sm"
                type="button"
                variant={destructive ? "destructive" : "default"}
              >
                {pending ? <Spinner /> : null}
                {confirmLabel}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
