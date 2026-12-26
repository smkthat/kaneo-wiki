/** Keep Wiki deep links scoped to one accepted browser navigation. */
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { type CardKind, isCardKind } from "../../card-preferences.js";

export function wikiHref(workspaceId: string, projectId: string | null = null, pageId: string | null = null) {
  const route = `/dashboard/workspace/${encodeURIComponent(workspaceId)}/plugin/wiki/docs`;
  if (!projectId) return route;
  const project = `#project=${encodeURIComponent(projectId)}`;
  return pageId ? `${route}${project}&page=${encodeURIComponent(pageId)}` : `${route}${project}`;
}

export function wikiSelection(hash: string) {
  const params = new URLSearchParams(hash.slice(1));
  const projectId = params.get("project") || null;
  return { projectId, pageId: projectId ? params.get("page") || null : null };
}

export function cardSettingsHref(
  workspaceId: string,
  projectId: string,
  pageId: string | null,
  kind: CardKind = "task",
) {
  return `${wikiHref(workspaceId, projectId, pageId)}&cards=${kind}`;
}

export function cardSelection(hash: string) {
  const params = new URLSearchParams(hash.slice(1));
  const kind = params.get("cards");
  return params.get("project") && isCardKind(kind) ? kind : null;
}

type LeaveMessage = "cardDiscardDraft" | "leaveDraft" | "liveLeave" | "liveDiscardReview";
export type LeaveGuard = { messageKey: LeaveMessage; discard: () => void };

export function clearLeaveGuard(guard: { current: LeaveGuard | null }) {
  guard.current = null;
}

// Only the owner may release the guard. Another panel may already have replaced it.
export function registerLeaveGuard(guard: { current: LeaveGuard | null }, next: LeaveGuard) {
  guard.current = next;
  return () => {
    if (guard.current === next) clearLeaveGuard(guard);
  };
}
type PendingNavigation = {
  action: () => void;
  messageKey: LeaveMessage;
  trigger: HTMLElement | null;
};

export const WikiLocation = createContext<{ hash: string } | null>(null);

/** Editor and reader share a visit. Following the same task link again creates a fresh location. */
export const handledTaskLinks = new WeakSet<{ hash: string }>();

export function useWikiNavigation(workspaceId: string) {
  const [location, setLocation] = useState(() => ({
    hash: window.location.hash,
  }));
  const { hash } = location;
  const [pending, setPending] = useState<PendingNavigation | null>(null);
  const acceptedHash = useRef(hash);
  const acceptedEntry = useRef(window.navigation?.currentEntry?.key);
  const guard = useRef<LeaveGuard | null>(null);
  const path = wikiHref(workspaceId);
  const confirmLeave = useCallback((action: () => void, trigger = document.activeElement) => {
    if (guard.current) {
      const { messageKey } = guard.current;
      setPending(
        (current) =>
          current ?? {
            action,
            messageKey,
            trigger: trigger instanceof HTMLElement ? trigger : null,
          },
      );
      return false;
    }
    action();
    return true;
  }, []);

  useEffect(() => {
    const acceptLocation = (nextHash: string) => {
      acceptedHash.current = nextHash;
      acceptedEntry.current = window.navigation?.currentEntry?.key;
      setLocation({ hash: nextHash });
    };
    const onHashChange = () => {
      const current = window.location;
      if (current.pathname !== path || current.hash === acceptedHash.current) return;

      const { hash: nextHash, pathname, search } = current;
      if (guard.current) {
        const browser = window.navigation;
        const target = browser?.currentEntry?.key;
        const previous = acceptedEntry.current;
        if (
          browser &&
          target &&
          previous &&
          target !== previous &&
          browser.entries().some(({ key }) => key === previous)
        ) {
          // Return to the draft while keeping both history entries.
          const rollback = browser.traverseTo(previous).finished ?? Promise.resolve();
          void rollback.catch(() => undefined);
          confirmLeave(() => {
            void rollback
              .then(
                () => browser.traverseTo(target).finished,
                () => window.location.assign(`${pathname}${search}${nextHash}`),
              )
              .catch(() => undefined);
          });
          return;
        }
        window.history.replaceState(window.history.state, "", `${pathname}${search}${acceptedHash.current}`);
      }
      confirmLeave(() => {
        if (window.location.hash !== nextHash)
          window.history.replaceState(window.history.state, "", `${pathname}${search}${nextHash}`);
        acceptLocation(nextHash);
      });
    };

    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!guard.current) return;
      event.preventDefault();
      event.returnValue = "";
    };

    let checkLocation = 0;
    const onNavigationClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest("a[href]");
      // Only the main menu and projects navigate. Footer buttons can open dialogs on this route.
      const sidebarButton = event.target.closest<HTMLButtonElement>(
        '[data-sidebar="content"] button[data-sidebar="menu-button"]:not([aria-expanded], [aria-haspopup])',
      );
      if (!(link instanceof HTMLAnchorElement) && !sidebarButton) return;

      let checkAfterClick = Boolean(sidebarButton);
      if (link instanceof HTMLAnchorElement) {
        if (link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
        const next = new URL(link.href);
        const sameOrigin = next.origin === window.location.origin;
        if (next.href === window.location.href) {
          if (link.closest(".wiki-task-panel") && next.pathname === path) {
            event.preventDefault();
            confirmLeave(() => acceptLocation(next.hash), link);
          }
          return;
        }
        if (
          (sameOrigin &&
            /^\/api\/plugins\/wiki\/projects\/[^/]+\/pages\/[^/]+\/assets\/[^/]+\/download$/.test(next.pathname)) ||
          !/^https?:$/.test(next.protocol)
        )
          return;
        checkAfterClick = sameOrigin && next.pathname === path;
      }

      if (guard.current) {
        event.preventDefault();
        event.stopPropagation();
        const trigger = sidebarButton ?? (link instanceof HTMLAnchorElement ? link : null);
        confirmLeave(() => trigger?.click(), trigger);
        return;
      }

      // The host sidebar can revisit this route using pushState.
      if (checkAfterClick) {
        window.cancelAnimationFrame(checkLocation);
        checkLocation = window.requestAnimationFrame(onHashChange);
      }
    };

    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", onHashChange);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onNavigationClick, true);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onHashChange);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onNavigationClick, true);
      window.cancelAnimationFrame(checkLocation);
    };
  }, [confirmLeave, path]);

  return {
    location,
    selection: wikiSelection(hash),
    cardKind: cardSelection(hash),
    guard,
    confirmLeave,
    pending,
    cancelLeave: () => setPending(null),
    discardAndLeave: () => {
      if (!pending) return;
      const draftGuard = guard.current;
      guard.current = null;
      draftGuard?.discard();
      setPending(null);
      pending.action();
    },
    navigate: (projectId: string | null, pageId: string | null = null) =>
      confirmLeave(() => window.location.assign(wikiHref(workspaceId, projectId, pageId))),
  };
}
