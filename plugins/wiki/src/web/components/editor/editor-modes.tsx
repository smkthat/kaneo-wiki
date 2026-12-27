/** Share icon-only manual tabs and the guarded live-to-source mode action. */
import { Tabs } from "@base-ui/react/tabs";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button } from "@kaneo/plugin-sdk/ui";
import { CodeXml, TextCursorInput } from "lucide-react";
import type { ReactElement } from "react";
import { useWikiT } from "../../hooks/use-wiki-t.js";

/** Compose a named mode trigger without changing its tab or toggle semantics. */
function ModeIcon({
  source = false,
  render,
  disabled,
}: {
  source?: boolean;
  render: ReactElement;
  disabled?: boolean;
}) {
  const t = useWikiT();
  const label = t(source ? "editorSource" : "editorVisual");
  const Icon = source ? CodeXml : TextCursorInput;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={render} disabled={disabled} className="wiki-editor-mode" aria-label={label}>
        <Icon size={16} aria-hidden="true" />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" sideOffset={4} className="wiki-editor-tooltip-positioner">
          <Tooltip.Popup className="wiki-editor-tooltip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** Keep manual editor tabs in their owning Tabs context, including when portaled. */
export function EditorModeTabs({ disabled, sourceOnly }: { disabled?: boolean; sourceOnly: boolean }) {
  const t = useWikiT();
  return (
    <Tooltip.Provider>
      <Tabs.List className="wiki-editor-modes" aria-label={t("editorMode")} activateOnFocus>
        <ModeIcon
          disabled={disabled || sourceOnly}
          render={
            <Tabs.Tab
              value="visual"
              disabled={disabled || sourceOnly}
              render={<Button type="button" size="icon-sm" variant="ghost" />}
            />
          }
        />
        <ModeIcon
          source
          disabled={disabled}
          render={
            <Tabs.Tab
              value="source"
              disabled={disabled}
              render={<Button type="button" size="icon-sm" variant="ghost" />}
            />
          }
        />
      </Tabs.List>
    </Tooltip.Provider>
  );
}

/** Keep visual selected until the existing live flush successfully opens source mode. */
export function LiveEditorModes({ disabled, onSource }: { disabled: boolean; onSource: () => void }) {
  const t = useWikiT();
  return (
    <Tooltip.Provider>
      <ToggleGroup<"visual" | "source">
        className="wiki-editor-modes"
        aria-label={t("editorMode")}
        value={["visual"]}
        disabled={disabled}
        onValueChange={(values) => {
          if (values.includes("source")) onSource();
        }}
      >
        <ModeIcon
          disabled={disabled}
          render={<Toggle value="visual" render={<Button type="button" size="icon-sm" variant="ghost" />} />}
        />
        <ModeIcon
          source
          disabled={disabled}
          render={<Toggle value="source" render={<Button type="button" size="icon-sm" variant="ghost" />} />}
        />
      </ToggleGroup>
    </Tooltip.Provider>
  );
}
