import { ChevronRight } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { WikiButton } from "../primitives.js";
import "./materials-section.css";

export const materialKinds = ["documents", "tasks", "attachments"] as const;
export type MaterialKind = (typeof materialKinds)[number];
export type MaterialState = { count: number | undefined; open?: boolean };
export type MaterialSections = Record<MaterialKind, MaterialState>;
const initialSections = (): MaterialSections => ({
  documents: { count: undefined },
  tasks: { count: undefined },
  attachments: { count: undefined },
});

export function useMaterials(pageKey: string) {
  const [state, setState] = useState({ pageKey, sections: initialSections() });
  const sections = state.pageKey === pageKey ? state.sections : initialSections();
  const report = useCallback(
    (kind: MaterialKind, count: number | undefined) => {
      setState((previous) => {
        const sections = previous.pageKey === pageKey ? previous.sections : initialSections();
        if (previous.pageKey === pageKey && sections[kind].count === count) return previous;
        return {
          pageKey,
          sections: { ...sections, [kind]: { ...sections[kind], count } },
        };
      });
    },
    [pageKey],
  );
  const setOpen = (kind: MaterialKind, open: boolean) =>
    setState((previous) => ({
      pageKey,
      sections: {
        ...(previous.pageKey === pageKey ? previous.sections : initialSections()),
        [kind]: {
          ...(previous.pageKey === pageKey ? previous.sections[kind] : { count: undefined }),
          open,
        },
      },
    }));
  const ready = materialKinds.filter((kind) => sections[kind].count !== undefined);
  const anyOpen = ready.some((kind) => materialOpen(sections[kind]));
  const toggleAll = () => {
    const next = { ...sections };
    for (const kind of ready) next[kind] = { ...sections[kind], open: !anyOpen };
    setState({ pageKey, sections: next });
  };
  return {
    sections,
    report,
    setOpen,
    anyOpen,
    canToggleAll: ready.length > 0,
    toggleAll,
  };
}

/** Restore focus to a visible group control when its occurrence trigger is hidden. */
export function materialReturnTarget(target: HTMLElement | null): HTMLElement | null {
  if (!target?.isConnected) return null;
  const group = target.closest("[data-material-kind]");
  if (target.closest(".wiki-material-body[hidden]"))
    return group?.querySelector<HTMLElement>("h3 button") ?? group?.querySelector<HTMLElement>("h3") ?? null;
  return target;
}

export function materialOpen(state: MaterialState) {
  return state.open ?? (state.count !== undefined && state.count > 0);
}
export const MaterialsContext = createContext<ReturnType<typeof useMaterials> | null>(null);

export function MaterialsSection({
  kind,
  label,
  count,
  headingId,
  actions,
  children,
  className = "wiki-work-panel",
  embedded = true,
}: {
  kind: MaterialKind;
  label: string;
  count: number | undefined;
  headingId: string;
  actions: ReactNode;
  children: ReactNode;
  className?: string;
  embedded?: boolean;
}) {
  const context = useContext(MaterialsContext);
  const controlled = embedded ? context : null;
  const report = controlled?.report;
  useLayoutEffect(() => {
    report?.(kind, count);
  }, [report, kind, count]);
  const open = !controlled || count === undefined || materialOpen(controlled.sections[kind]);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const contentId = `${headingId}-content`;
  useEffect(() => {
    if (!open && body.current?.contains(document.activeElement)) heading.current?.focus();
  }, [open]);
  useEffect(() => {
    if (focused.current && !focused.current.isConnected) {
      focused.current = null;
      heading.current?.focus();
    }
  });
  const Heading = embedded ? "h3" : "h2";
  return (
    <section className={className} aria-labelledby={headingId} data-material-kind={kind}>
      <div className="wiki-panel-heading-row wiki-material-heading-row">
        <Heading id={headingId} ref={heading} tabIndex={-1}>
          {controlled ? (
            <WikiButton
              className="wiki-material-toggle"
              variant="ghost"
              size="xs"
              disabled={count === undefined}
              aria-expanded={open}
              aria-controls={contentId}
              onClick={() => controlled.setOpen(kind, !open)}
            >
              <ChevronRight aria-hidden="true" size={14} data-open={open} />
              <span>{label}</span>
            </WikiButton>
          ) : (
            label
          )}
          {controlled && count !== undefined && (
            <span className="wiki-material-count wiki-material-count--inline">{count}</span>
          )}
        </Heading>
        <div
          className="wiki-actions wiki-material-actions"
          onClickCapture={() => {
            if (controlled && !open) controlled.setOpen(kind, true);
          }}
        >
          {controlled && count !== undefined && (
            <span className="wiki-material-count wiki-material-count--trailing">{count}</span>
          )}
          {actions}
        </div>
      </div>
      <div
        id={contentId}
        className="wiki-material-body"
        ref={body}
        onBlurCapture={() => {
          focused.current = null;
        }}
        onFocusCapture={(event) => {
          focused.current = event.target as HTMLElement;
        }}
        hidden={!open}
      >
        {children}
      </div>
    </section>
  );
}
