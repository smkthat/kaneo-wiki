import { Popover } from "@base-ui/react/popover";
import { Button, Input } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { AtSign, Search } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { WikiSelect } from "../../panel-controls.js";
import { applyEntity } from "./commands.js";
import { useEntityContext, useEntitySearch } from "./context.js";
import type { EntityRecord } from "./data.js";
import { entityGlyphs } from "./glyphs.js";
import { displayKeys, kindKeys } from "./labels.js";
import { closeEntityPicker, type EntityPickerRequest, entityPickerKey, openEntityPicker } from "./picker-state.js";
import { type EntityDisplay, type EntityKind, entityKinds } from "../../../../shared/document/entities/schema.js";
import { canCreateEntityDisplay } from "../../../../shared/document/entities/display-policy.js";

type EntityContext = NonNullable<ReturnType<typeof useEntityContext>>;

function usePickerRequest(editor: Editor) {
  const subscribe = useCallback(
    (listener: () => void) => {
      editor.on("transaction", listener);
      return () => {
        editor.off("transaction", listener);
      };
    },
    [editor],
  );
  const getSnapshot = useCallback(() => entityPickerKey.getState(editor.state)?.request ?? null, [editor]);
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

export function WikiEntityTrigger({ editor }: { editor: Editor }) {
  const t = useWikiT();
  const context = useEntityContext();
  const request = usePickerRequest(editor);
  if (!context || !editor.isEditable) return null;
  return (
    <Button
      aria-expanded={request?.mode === "insert"}
      aria-haspopup="dialog"
      aria-label={t("entityInsert")}
      title={t("entityInsert")}
      onClick={() => openEntityPicker(editor)}
      size="icon-xs"
      type="button"
      variant="ghost"
    >
      <AtSign aria-hidden="true" size={16} />
    </Button>
  );
}

export function WikiEntityPicker({ editor }: { editor: Editor }) {
  const context = useEntityContext();
  const request = usePickerRequest(editor);
  if (!context || !editor.isEditable || !request) return null;
  return <EntityPicker key={request.mode} editor={editor} context={context} request={request} />;
}

function EntityPicker({
  editor,
  context,
  request,
}: {
  editor: Editor;
  context: EntityContext;
  request: EntityPickerRequest;
}) {
  const t = useWikiT();
  const mention = request.mode === "mention";
  const [input, setInput] = useState("");
  const [kind, setKind] = useState<EntityKind | undefined>(mention ? "user" : request.kind);
  const [display, setDisplay] = useState<EntityDisplay>(
    mention ? "mention" : request.display === "mention" && request.kind !== "user" ? "inline" : request.display,
  );
  const [active, setActive] = useState(0);
  const term = mention ? request.term : input;
  const [search, setSearch] = useState(term);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(term), 130);
    return () => window.clearTimeout(timer);
  }, [term]);
  const { items, loading, error } = useEntitySearch(context, kind ? [kind] : entityKinds, search);
  const readyItems = search === term ? items : [];
  const activeIndex = Math.min(active, Math.max(0, readyItems.length - 1));
  const listId = useId();
  const inputId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const activeId = readyItems.length ? optionId(activeIndex) : undefined;
  const anchor = useMemo(
    () => ({
      contextElement: editor.view.dom,
      getBoundingClientRect() {
        const position = Math.min(request.range.from, editor.state.doc.content.size);
        const { left, right, top, bottom } = editor.view.coordsAtPos(position);
        return new DOMRect(left, top, right - left, bottom - top);
      },
    }),
    [editor, request.range.from],
  );

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  function select(item: EntityRecord) {
    const current = entityPickerKey.getState(editor.state)?.request;
    if (!current || current.mode !== request.mode) return;
    closeEntityPicker(editor);
    applyEntity(editor, current.range, item, display, {
      mentionSpace: mention,
      t,
    });
    editor.view.focus();
  }

  function onKeyDown(event: KeyboardEvent | globalThis.KeyboardEvent) {
    if (("nativeEvent" in event ? event.nativeEvent : event).isComposing) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === "ArrowDown" ? 1 : -1;
        if (readyItems.length) setActive((activeIndex + step + readyItems.length) % readyItems.length);
        break;
      }
      case "Enter":
        if (readyItems[activeIndex]) {
          event.preventDefault();
          event.stopPropagation();
          select(readyItems[activeIndex]);
        }
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeEntityPicker(editor);
        editor.view.focus();
        break;
    }
  }

  useLayoutEffect(() => {
    if (!mention) return;
    const dom = editor.view.dom;
    const originalControls = dom.getAttribute("aria-controls");
    const originalActive = dom.getAttribute("aria-activedescendant");
    dom.setAttribute("aria-controls", listId);
    if (activeId) dom.setAttribute("aria-activedescendant", activeId);
    dom.addEventListener("keydown", onKeyDown, true);
    return () => {
      if (originalControls === null) dom.removeAttribute("aria-controls");
      else dom.setAttribute("aria-controls", originalControls);
      if (originalActive === null) dom.removeAttribute("aria-activedescendant");
      else dom.setAttribute("aria-activedescendant", originalActive);
      dom.removeEventListener("keydown", onKeyDown, true);
    };
  });

  const pending = loading || search !== term;
  return (
    <Popover.Root
      open
      modal={false}
      onOpenChange={(open, details) => {
        if (open) return;
        closeEntityPicker(editor);
        if (details.reason === "escape-key") editor.view.focus();
      }}
    >
      <Popover.Portal>
        <Popover.Positioner align="start" anchor={anchor} className="wiki-entity-positioner" sideOffset={8}>
          <Popover.Popup
            className="wiki-entity-picker"
            initialFocus={mention ? false : () => document.getElementById(inputId)}
            finalFocus={false}
          >
            <Popover.Title className="wiki-entity-picker-title">
              {mention ? t("entityMentionPrompt") : t("entityInsert")}
            </Popover.Title>
            {!mention && (
              <>
                <div className="wiki-entity-search">
                  <Search aria-hidden="true" size={15} />
                  <Input
                    aria-activedescendant={activeId}
                    aria-autocomplete="list"
                    aria-controls={listId}
                    aria-expanded="true"
                    aria-label={t("entitySearch")}
                    id={inputId}
                    role="combobox"
                    onChange={(event) => {
                      setInput(event.currentTarget.value);
                      setActive(0);
                    }}
                    onKeyDown={onKeyDown}
                    placeholder={t("entitySearchPlaceholder")}
                    value={input}
                  />
                </div>
                <div className="wiki-entity-picker-filters">
                  <WikiSelect<EntityKind | "">
                    compact
                    label={t("entityKind")}
                    ariaLabel={t("entityReferenceKind")}
                    value={kind ?? ""}
                    onChange={(value) => {
                      setKind(value || undefined);
                      if (value !== "user" && display === "mention") setDisplay("inline");
                      setActive(0);
                    }}
                    options={[
                      { value: "", label: t("entityAllKinds") },
                      ...entityKinds.map((value) => ({
                        value,
                        label: t(kindKeys[value].label),
                      })),
                    ]}
                  />
                  <WikiSelect
                    compact
                    label={t("entityDisplay")}
                    ariaLabel={t("entityReferenceDisplay")}
                    value={display}
                    onChange={(value) => {
                      if (value) setDisplay(value);
                    }}
                    options={(Object.keys(displayKeys) as EntityDisplay[])
                      .filter((value) => value !== "mention" || kind === "user")
                      .filter((value) => !kind || canCreateEntityDisplay(kind, value))
                      .map((value) => ({
                        value,
                        label: t(displayKeys[value]),
                      }))}
                  />
                </div>
              </>
            )}
            <div className="wiki-entity-results" id={listId} role="listbox" aria-label={t("entityMatches")}>
              {readyItems.map((item, index) => {
                const Icon = entityGlyphs[item.kind];
                return (
                  <div key={`${item.kind}:${item.id}`} role="presentation">
                    <button
                      aria-selected={index === activeIndex}
                      className="wiki-entity-option"
                      id={optionId(index)}
                      role="option"
                      tabIndex={-1}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => select(item)}
                    >
                      <Icon aria-hidden="true" size={15} />
                      <span className="wiki-entity-option-title">{item.title}</span>
                      <span className="wiki-entity-option-meta">{item.key ?? t(kindKeys[item.kind].label)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            {!readyItems.length && (
              <p className="wiki-entity-empty" role="status">
                {pending ? t("entitySearching") : error ? t("entitySearchFailed") : t("entityNoMatches")}
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
