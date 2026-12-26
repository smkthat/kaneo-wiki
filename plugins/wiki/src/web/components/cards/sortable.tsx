/** Support dragging, keyboard reordering and the field move dialog in card settings. */
import { Dialog } from "@base-ui/react/dialog";
import { closestCenter, DndContext, type Modifier, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ChevronDown, ChevronsDown, ChevronsUp, ChevronUp, GripVertical, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { WikiButton } from "../primitives.js";

const moves = [
  ["Home", "cardFirst", ChevronsUp],
  ["ArrowUp", "cardUp", ChevronUp],
  ["ArrowDown", "cardDown", ChevronDown],
  ["End", "cardLast", ChevronsDown],
] as const;

function destinations(index: number, total: number) {
  return { Home: 0, ArrowUp: index - 1, ArrowDown: index + 1, End: total - 1 };
}

/** Keep Escape on the opening grip inside the dialog until focus reaches the portal. */
function SortableRow({
  id,
  index,
  total,
  name,
  move,
  showMenu,
  dismissMenu,
  children,
}: {
  id: string;
  index: number;
  total: number;
  name: string;
  move: (position: number) => void;
  showMenu: () => void;
  dismissMenu?: () => void;
  children: ReactNode;
}) {
  const t = useWikiT();
  const { setNodeRef, setActivatorNodeRef, transform, transition, isDragging, listeners, attributes } = useSortable({
    id,
  });
  return (
    <li
      ref={setNodeRef}
      className="wiki-card-field"
      data-lifted={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onPointerDown={(event) => {
        if (
          event.pointerType === "mouse" &&
          event.target instanceof Element &&
          !event.target.closest('button,[role="switch"],input,label')
        )
          listeners?.onPointerDown?.(event);
      }}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="wiki-card-grip"
        {...listeners}
        aria-label={t("cardMove", { field: name })}
        aria-haspopup="dialog"
        title={t("cardMoveTitle")}
        aria-describedby={attributes["aria-describedby"]}
        onClick={showMenu}
        onKeyDown={(event) => {
          if (dismissMenu && event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            dismissMenu();
            return;
          }
          const match = moves.find(([key]) => key === event.key);
          if (!match || event.altKey || event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          event.stopPropagation();
          if (!isDragging) move(destinations(index, total)[match[0]]);
        }}
      >
        <GripVertical aria-hidden="true" size={17} />
      </button>
      {children}
    </li>
  );
}

// dnd-kit's default viewport includes the sticky preview and save bar.
function visibleArea(list: HTMLElement) {
  const viewport = list.closest<HTMLElement>(".wiki-card-scroll");
  if (!viewport) return;
  const rect = viewport.getBoundingClientRect();
  const preview = viewport.querySelector<HTMLElement>(".wiki-card-example");
  const footer = viewport.querySelector(".wiki-card-save");
  return {
    viewport,
    top:
      preview && getComputedStyle(preview).position === "sticky"
        ? Math.max(rect.top, preview.getBoundingClientRect().bottom)
        : rect.top,
    bottom: Math.min(rect.bottom, footer?.getBoundingClientRect().top ?? rect.bottom),
  };
}

function trackPointer(list: HTMLElement, start: PointerEvent) {
  const box = list.closest(".wiki-card-scroll")?.querySelector<HTMLElement>(".wiki-card-preview-box");
  if (box) box.style.blockSize = `${box.getBoundingClientRect().height}px`;
  let y = start.clientY;
  const update = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) y = event.clientY;
  };
  const cancel = () =>
    list.dispatchEvent(
      new PointerEvent("pointercancel", {
        bubbles: true,
        pointerId: start.pointerId,
      }),
    );
  let frame = 0;
  function scroll() {
    const area = visibleArea(list);
    if (!area) return;
    const { viewport, top, bottom } = area;
    const bounds = list.getBoundingClientRect();
    const speed =
      y < top + 48 ? -Math.min(14, (top + 48 - y) / 3) : y > bottom - 48 ? Math.min(14, (y - bottom + 48) / 3) : 0;
    if (speed < 0) viewport.scrollTop += Math.max(speed, Math.min(0, bounds.top - top));
    if (speed > 0) viewport.scrollTop += Math.min(speed, Math.max(0, bounds.bottom - bottom));
    frame = requestAnimationFrame(scroll);
  }
  frame = requestAnimationFrame(scroll);
  document.addEventListener("pointermove", update);
  window.addEventListener("blur", cancel);
  window.addEventListener("storage", cancel);
  return () => {
    box?.style.removeProperty("block-size");
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", update);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("storage", cancel);
  };
}

/** Track the selected field and commit an order only after a move completes. */
export function SortableFields({
  order,
  name,
  commit,
  preview,
  reset,
  children,
}: {
  order: string[];
  name: (id: string) => string;
  commit: (order: string[]) => void;
  preview: (order: string[] | null) => void;
  reset?: () => void;
  children: (id: string) => ReactNode;
}) {
  const t = useWikiT();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const list = useRef<HTMLOListElement>(null);
  const stop = useRef<(() => void) | undefined>(undefined);
  const [selected, setSelected] = useState<string | null>(null);
  const [announcement, announce] = useState("");
  const hint = useId();
  const total = order.length;
  const index = selected ? order.indexOf(selected) : -1;
  const position = (id: string, at: number) => t("cardMoved", { field: name(id), index: at + 1, total });
  const grip = (at: number) => list.current?.children[at]?.querySelector<HTMLButtonElement>(".wiki-card-grip");
  useEffect(
    () => () => {
      if (!stop.current) return;
      stop.current();
      preview(null);
    },
    [preview],
  );
  function move(id: string, at: number, drag = false) {
    const from = order.indexOf(id);
    if (at < 0 || at >= total || from < 0) return;
    const target = grip(from);
    if (from !== at) commit(arrayMove(order, from, at));
    if (!drag) announce(position(id, at));
    target?.focus({ preventScroll: true });
    if (!drag) requestAnimationFrame(() => target?.scrollIntoView?.({ block: "nearest" }));
  }
  function finish() {
    stop.current?.();
    stop.current = undefined;
    preview(null);
  }
  const clip: Modifier = ({ transform, draggingNodeRect: rect }) => {
    const area = list.current && visibleArea(list.current);
    if (!area || !rect) return transform;
    return {
      ...transform,
      y: Math.max(area.top - rect.top, Math.min(area.bottom - rect.bottom, transform.y)),
    };
  };
  return (
    <>
      <div className="wiki-card-row wiki-card-sort">
        <small id={hint}>{t("cardSortHint")}</small>
        {reset ? (
          <WikiButton
            type="button"
            size="xs"
            variant="ghost"
            className="wiki-card-reset"
            title={t("cardResetOrder")}
            aria-label={t("cardResetOrder")}
            onClick={() => {
              reset();
              requestAnimationFrame(() => grip(0)?.focus());
            }}
          >
            <RotateCcw aria-hidden="true" size={13} />
            {t("cardOrder")}
          </WikiButton>
        ) : null}
      </div>
      <div role="status" className="wiki-visually-hidden">
        {announcement}
      </div>
      <DndContext
        sensors={sensors}
        autoScroll={false}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis, clip, restrictToParentElement]}
        accessibility={{
          screenReaderInstructions: { draggable: t("cardSortHelp") },
          announcements: {
            onDragStart: ({ active }) => t("cardMove", { field: name(String(active.id)) }),
            onDragOver: ({ active, over }) =>
              over ? position(String(active.id), order.indexOf(String(over.id))) : undefined,
            onDragEnd: ({ active, over }) =>
              over ? position(String(active.id), order.indexOf(String(over.id))) : t("cardMoveCancelled"),
            onDragCancel: () => t("cardMoveCancelled"),
          },
        }}
        onDragStart={({ activatorEvent }) => {
          if (list.current && activatorEvent instanceof PointerEvent)
            stop.current = trackPointer(list.current, activatorEvent);
          preview(order);
        }}
        onDragOver={({ active, over }) => {
          const from = order.indexOf(String(active.id));
          const to = over ? order.indexOf(String(over.id)) : -1;
          preview(from >= 0 && to >= 0 ? arrayMove(order, from, to) : order);
        }}
        onDragEnd={({ active, over }) => {
          finish();
          if (over) move(String(active.id), order.indexOf(String(over.id)), true);
        }}
        onDragCancel={({ active }) => {
          finish();
          grip(order.indexOf(String(active.id)))?.focus({
            preventScroll: true,
          });
        }}
      >
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ol ref={list} aria-describedby={hint} className="wiki-card-box wiki-card-order">
            {order.map((id, i) => (
              <SortableRow
                key={id}
                id={id}
                name={name(id)}
                index={i}
                total={total}
                move={(at) => move(id, at)}
                showMenu={() => setSelected(id)}
                dismissMenu={index === i ? () => setSelected(null) : undefined}
              >
                {children(id)}
              </SortableRow>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Dialog.Root
        open={index >= 0}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="wiki-panel-dialog-backdrop" />
          <Dialog.Viewport className="wiki-panel-dialog-viewport">
            <Dialog.Popup className="wiki-panel-dialog-popup wiki-card-move">
              <div className="wiki-panel-dialog-header">
                <Dialog.Title className="wiki-panel-dialog-title">{selected && name(selected)}</Dialog.Title>
                <Dialog.Description className="wiki-panel-dialog-description">
                  {t("cardPosition", { index: index + 1, total })}
                </Dialog.Description>
              </div>
              <div className="wiki-panel-dialog-body">
                {moves.map(([key, label, Icon]) => {
                  const at = destinations(index, total)[key];
                  return (
                    <WikiButton
                      key={key}
                      type="button"
                      disabled={at === index || at < 0 || at >= total}
                      onClick={() => {
                        if (selected) move(selected, at);
                        setSelected(null);
                      }}
                    >
                      <Icon aria-hidden="true" size={15} />
                      {t(label)}
                    </WikiButton>
                  );
                })}
              </div>
              <div className="wiki-panel-dialog-footer">
                <Dialog.Close render={<WikiButton type="button" />}>{t("close")}</Dialog.Close>
              </div>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
