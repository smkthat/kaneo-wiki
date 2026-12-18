import { Drawer } from "@base-ui/react/drawer";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  PanelLeft,
  PanelsTopLeft,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardKind } from "../../../card-preferences.js";
import { LoadState, WikiButton } from "../primitives.js";
import { CardPreview } from "../editor/entities/card-preview.js";
import type { LeaveGuard } from "../../lib/navigation.js";
import { WikiConfirm } from "../panel-controls.js";
import { FieldWarning, KindPicker } from "./controls.js";
import { useCardDraft } from "../../hooks/use-card-draft.js";

type Props = {
  projectName: string;
  labelDirectory?: React.ReactNode;
  canManage: boolean;
  initialKind: CardKind;
  onBack: () => void;
  guard: RefObject<LeaveGuard | null>;
};
import { SettingsFields, SaveBar } from "./settings-fields.js";
export function CardSettings({ projectName, labelDirectory, initialKind, canManage, onBack, guard }: Props) {
  const t = useWikiT();
  const [kind, setKind] = useState(initialKind);
  const [showLabels, setShowLabels] = useState(false);
  const [project, setProject] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [confirm, setConfirm] = useState<(() => void) | null>(null);
  const [preview, setPreview] = useState<string[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const shared = project && canManage;
  const settings = useCardDraft(kind, shared, guard);
  const { model, dirty, pending, view } = settings;
  const title = t(showLabels ? "labels" : shared ? "cardDefaults" : "cardDisplay");
  const status = shared ? (dirty ? "cardUnsaved" : "cardSaved") : model.persistent ? "cardAutoSave" : "cardNoStorage";
  const StatusIcon = (shared ? dirty : !model.persistent) ? CircleAlert : Check;

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    heading.current?.focus({ preventScroll: true });
    const resize = () => {
      const narrow = node.clientWidth > 0 && node.clientWidth < 760;
      setMobile(narrow);
      if (!narrow) setOpen(false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    return () => observer.disconnect();
  }, []);

  function navigate(action: () => void) {
    if (pending || preview) return;
    setOpen(false);
    if (dirty) setConfirm(() => action);
    else action();
  }
  useEffect(() => {
    if (preview || open || confirm || pending) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (event.target instanceof Node && !root.current?.contains(event.target)) return;
      event.preventDefault();
      if (dirty) setConfirm(() => onBack);
      else onBack();
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [preview, open, confirm, pending, onBack, dirty]);
  function scope(next: boolean) {
    if (next === project && !showLabels) {
      setOpen(false);
      return;
    }
    navigate(() => {
      setProject(next);
      setShowLabels(false);
      if (scroll.current) scroll.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    });
  }
  const nav = (
    <nav aria-label={t("cardSettings")} className="wiki-card-nav">
      <WikiButton type="button" variant="ghost" className="wiki-card-back" onClick={() => navigate(onBack)}>
        <ChevronLeft aria-hidden="true" size={16} />
        {t("wiki")}
      </WikiButton>
      <small>{t("cardPersonal")}</small>
      <WikiButton
        type="button"
        variant="ghost"
        aria-current={!shared ? "page" : undefined}
        onClick={() => scope(false)}
      >
        <SlidersHorizontal aria-hidden="true" size={16} />
        {t("cardDisplay")}
      </WikiButton>
      {canManage ? (
        <>
          <small>{t("entityProject")}</small>
          <WikiButton type="button" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <PanelsTopLeft aria-hidden="true" size={16} />
            <span>{projectName}</span>
            {expanded ? <ChevronDown aria-hidden="true" size={14} /> : <ChevronRight aria-hidden="true" size={14} />}
          </WikiButton>
          {expanded ? (
            <div className="wiki-card-rail">
              <WikiButton
                type="button"
                variant="ghost"
                aria-current={shared ? "page" : undefined}
                onClick={() => scope(true)}
              >
                {t("cardDefaults")}
              </WikiButton>
            </div>
          ) : null}
        </>
      ) : null}
      {labelDirectory && (
        <WikiButton
          type="button"
          variant="ghost"
          aria-current={showLabels ? "page" : undefined}
          onClick={() => navigate(() => setShowLabels(true))}
        >
          {t("labels")}
        </WikiButton>
      )}
    </nav>
  );
  const toggle = (
    <WikiButton type="button" size="icon-sm" variant="ghost" aria-label={t("cardMenu")} title={t("cardMenu")}>
      <PanelLeft aria-hidden="true" size={15} />
    </WikiButton>
  );
  return (
    <div className="wiki-card-settings" ref={root} data-expanded={(!mobile && !collapsed) || undefined}>
      {!mobile && !collapsed ? nav : null}
      <div className="wiki-card-frame">
        <div className="wiki-card-row wiki-card-crumb">
          {mobile ? (
            <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="left">
              <Drawer.Trigger render={toggle} />
              <Drawer.Portal>
                <Drawer.Backdrop className="wiki-drawer-backdrop" />
                <Drawer.Viewport className="wiki-drawer-viewport">
                  <Drawer.Popup className="wiki-drawer-popup">
                    <div className="wiki-drawer-heading">
                      <Drawer.Title>{t("cardSettings")}</Drawer.Title>
                      <Drawer.Close
                        render={<WikiButton type="button" size="icon-sm" variant="ghost" aria-label={t("close")} />}
                      >
                        <X aria-hidden="true" size={16} />
                      </Drawer.Close>
                    </div>
                    <Drawer.Content className="wiki-drawer-content">{nav}</Drawer.Content>
                  </Drawer.Popup>
                </Drawer.Viewport>
              </Drawer.Portal>
            </Drawer.Root>
          ) : (
            <WikiButton {...toggle.props} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} />
          )}
          <span>{t("cardSettings")}</span>
          <ChevronRight aria-hidden="true" size={13} />
          <span className="wiki-card-project">{projectName}</span>
          <ChevronRight className="wiki-card-project" aria-hidden="true" size={13} />
          <strong>{title}</strong>
        </div>
        <div className="wiki-card-scroll" ref={scroll} data-dragging={!!preview || undefined}>
          <div className="wiki-card-inner">
            <h1 tabIndex={-1} ref={heading}>
              {title}
            </h1>
            {showLabels ? (
              labelDirectory
            ) : (
              <>
                <div className="wiki-card-row wiki-card-lead">
                  <span>
                    {t(shared ? "cardProjectLead" : "cardPersonalLead", {
                      project: projectName,
                    })}
                  </span>
                  {!model.loading && !model.error ? (
                    <small role="status">
                      <StatusIcon aria-hidden="true" size={13} />
                      {t(status)}
                    </small>
                  ) : null}
                </div>
                <KindPicker
                  kind={kind}
                  select={(next) => {
                    if (next !== kind)
                      navigate(() => {
                        setKind(next);
                        if (scroll.current) scroll.current.scrollTop = 0;
                      });
                  }}
                />
                {model.loading || model.error ? (
                  <LoadState
                    skeleton="document"
                    error={model.error}
                    retry={() => void model.reload().catch(() => undefined)}
                  />
                ) : (
                  <>
                    <div className="wiki-card-example">
                      <div className="wiki-card-row">
                        {t("cardPreview")}
                        {kind === "task" ? (
                          <div className="wiki-card-row">
                            {[false, true].map((value) => (
                              <WikiButton
                                key={String(value)}
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-pressed={value === completed}
                                onClick={() => setCompleted(value)}
                              >
                                {t(value ? "cardCompleted" : "cardActive")}
                              </WikiButton>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="wiki-card-preview-box">
                        <CardPreview
                          kind={kind}
                          view={preview ? { ...view, order: preview } : view}
                          completed={completed && kind === "task"}
                        />
                      </div>
                    </div>
                    {settings.customError ? <FieldWarning model={model} /> : null}
                    <div inert={pending || (shared && settings.customError)}>
                      <SettingsFields
                        key={kind + shared}
                        kind={kind}
                        shared={shared}
                        settings={settings}
                        preview={setPreview}
                      />
                    </div>
                    {shared ? <SaveBar settings={settings} /> : null}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <WikiConfirm
        open={!!confirm}
        onOpenChange={(next) => {
          if (!next) setConfirm(null);
        }}
        title={t("discardDraft")}
        description={t("cardDiscardDraft")}
        confirmLabel={t("discardDraft")}
        destructive
        onConfirm={() => {
          settings.discard();
          setConfirm(null);
          confirm?.();
        }}
      />
    </div>
  );
}
