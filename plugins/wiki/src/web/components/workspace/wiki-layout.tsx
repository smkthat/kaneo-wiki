/** Keep project navigation accessible as a resizable sidebar or mobile drawer. */
import { Drawer } from "@base-ui/react/drawer";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { ChevronsLeft, ChevronsRight, ListTree, X } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { WikiButton, WikiIcon } from "../primitives.js";
import { sidebarWidth } from "../../lib/wiki-layout-width.js";

export const WikiReaderLayoutContext = createContext<{
  compact: boolean;
  register: (active: boolean) => void;
  openPages: () => void;
  open: boolean;
  pagesId: string;
  trigger?: RefObject<HTMLButtonElement | null>;
} | null>(null);

export function WikiReaderPagesButton() {
  const navigation = useContext(WikiReaderLayoutContext);
  const t = useWikiT();
  if (!navigation?.compact) return null;
  return (
    <WikiButton
      ref={navigation.trigger}
      className="wiki-reader-pages-button"
      size="icon-sm"
      variant="ghost"
      aria-label={t("pages")}
      title={t("pages")}
      aria-haspopup="dialog"
      aria-expanded={navigation.open}
      aria-controls={navigation.pagesId}
      onClick={navigation.openPages}
    >
      <ListTree size={17} aria-hidden="true" />
    </WikiButton>
  );
}

/** Persist the sidebar width and visibility per workspace and user. */
export function WikiLayout({
  sidebar,
  children,
  storageKey,
}: {
  sidebar: (close: () => void) => ReactNode;
  children: ReactNode;
  storageKey: string;
}) {
  const t = useWikiT();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const [available, setAvailable] = useState(0);
  const [open, setOpen] = useState(false);
  const [reader, setReader] = useState(false);
  const pagesTrigger = useRef<HTMLButtonElement>(null);
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 390px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 390px)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  const [dragging, setDragging] = useState(false);
  const collapsedKey = `${storageKey}:collapsed`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(collapsedKey) === "true";
    } catch {
      return false;
    }
  });
  const [preferred, setPreferred] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved >= 216 && saved <= 420 ? saved : 240;
    } catch {
      return 240;
    }
  });
  const mobile = available > 0 && available < 608;
  const openPages = useCallback(() => setOpen(true), []);
  const navigation = useMemo(
    () => ({
      compact,
      register: setReader,
      openPages,
      open,
      pagesId: `${id}-drawer`,
      trigger: pagesTrigger,
    }),
    [compact, openPages, open, id],
  );
  const toggleLabel = t(collapsed ? "showPages" : "hidePages");
  const ToggleIcon = collapsed ? ChevronsRight : ChevronsLeft;
  const width = sidebarWidth(preferred, available);
  const maximum = sidebarWidth(420, available);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth));
    setAvailable(element.clientWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!mobile) setOpen(false);
  }, [mobile]);
  function togglePanel() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(collapsedKey, String(!collapsed));
    } catch {
      /* The panel can still be toggled when storage is disabled. */
    }
  }
  function update(value: number) {
    const next = sidebarWidth(value, available);
    setPreferred(next);
    try {
      localStorage.setItem(storageKey, String(next));
    } catch {
      /* Browser storage can be unavailable. */
    }
  }
  function stopDrag() {
    drag.current = null;
    setDragging(false);
  }
  return (
    <WikiReaderLayoutContext.Provider value={navigation}>
      <div
        ref={root}
        className="wiki-layout"
        data-resizing={dragging || undefined}
        data-mobile={mobile || undefined}
        data-compact-reader={(compact && reader) || undefined}
        data-collapsed={(!mobile && collapsed) || undefined}
        style={
          mobile
            ? undefined
            : {
                gridTemplateColumns: collapsed ? "minmax(0, 1fr)" : `${width}px minmax(0, 1fr)`,
              }
        }
      >
        {mobile ? (
          <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="left">
            <div className="wiki-mobile-pages-bar" hidden={compact && reader}>
              <Drawer.Trigger render={<WikiButton size="sm" variant="ghost" />}>
                <WikiIcon name="file" className="wiki-mobile-pages-icon" />
                {t("pages")}
              </Drawer.Trigger>
            </div>
            <Drawer.Portal>
              <Drawer.Backdrop className="wiki-drawer-backdrop" />
              <Drawer.Viewport className="wiki-drawer-viewport">
                <Drawer.Popup
                  className="wiki-drawer-popup"
                  id={navigation.pagesId}
                  finalFocus={() =>
                    pagesTrigger.current?.isConnected && !pagesTrigger.current.closest("[hidden]")
                      ? pagesTrigger.current
                      : true
                  }
                >
                  <div className="wiki-drawer-heading">
                    <Drawer.Title>{t("pages")}</Drawer.Title>
                    <Drawer.Close aria-label={t("close")} render={<WikiButton size="icon-sm" variant="ghost" />}>
                      <X aria-hidden="true" size={16} />
                    </Drawer.Close>
                  </div>
                  <Drawer.Content className="wiki-drawer-content">{sidebar(() => setOpen(false))}</Drawer.Content>
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          </Drawer.Root>
        ) : (
          <>
            <div className="wiki-sidebar-slot" id={id} hidden={collapsed}>
              {sidebar(() => {})}
            </div>
            <div className="wiki-sidebar-edge" style={collapsed ? undefined : { insetInlineStart: width }}>
              {/* A keyboard-adjustable ARIA separator must be reachable by Tab. */}
              <hr
                hidden={collapsed}
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
                aria-label={t("resizePages")}
                aria-controls={id}
                aria-orientation="vertical"
                aria-valuemin={216}
                aria-valuemax={maximum}
                aria-valuenow={width}
                title={t("resizePagesHint")}
                className="wiki-sidebar-splitter"
                onDoubleClick={() => update(240)}
                onKeyDown={(event) => {
                  const step = event.shiftKey ? 32 : 8;
                  const values: Record<string, number> = {
                    ArrowLeft: width - step,
                    ArrowRight: width + step,
                    Home: 216,
                    End: maximum,
                  };
                  const next = values[event.key];
                  if (typeof next === "number") {
                    event.preventDefault();
                    update(next);
                  }
                }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = {
                    id: event.pointerId,
                    x: event.clientX,
                    width,
                  };
                  setDragging(true);
                }}
                onPointerMove={(event) => {
                  const start = drag.current;
                  if (start?.id === event.pointerId) update(start.width + event.clientX - start.x);
                }}
                onPointerUp={stopDrag}
                onPointerCancel={stopDrag}
                onLostPointerCapture={stopDrag}
              />
              <WikiButton
                aria-controls={id}
                aria-expanded={!collapsed}
                aria-label={toggleLabel}
                className="wiki-sidebar-toggle"
                onClick={togglePanel}
                size="icon-xs"
                title={toggleLabel}
                type="button"
              >
                <ToggleIcon aria-hidden="true" size={14} />
              </WikiButton>
            </div>
          </>
        )}
        {children}
      </div>
    </WikiReaderLayoutContext.Provider>
  );
}
