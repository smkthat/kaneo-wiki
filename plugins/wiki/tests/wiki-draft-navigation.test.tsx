// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useWikiNavigation, wikiHref } from "../src/web/lib/navigation.js";

let navigation: ReturnType<typeof useWikiNavigation>;
function Page({ match }: { match: string }) {
  const current = useWikiNavigation("w");
  useEffect(() => {
    navigation = current;
  }, [current]);
  return (
    <div className="wiki-task-panel">
      <a href={match}>Matches</a>
    </div>
  );
}

function traverse(direction: "back" | "forward") {
  return new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
    history[direction]();
  });
}

it.each(["back", "forward"] as const)(
  "keeps the draft on cancel and guards repeated task links and %s traversal",
  async (direction) => {
    const page = wikiHref("w", "p", "a"),
      match = page + "&task=t";
    history.replaceState(null, "", direction === "back" ? page : match);
    history.pushState(null, "", direction === "back" ? match : page);
    if (direction === "forward") await traverse("back");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div"),
      root = createRoot(host);
    document.body.append(host);
    const discard = vi.fn();
    const click = () => act(async () => host.querySelector("a")?.click());
    try {
      await act(async () => root.render(<Page match={match} />));
      navigation.guard.current = { messageKey: "leaveDraft", discard };
      await click();
      expect(navigation.pending?.messageKey).toBe("leaveDraft");
      await act(async () => navigation.cancelLeave());
      expect(discard).not.toHaveBeenCalled();
      await act(async () => traverse(direction));
      expect(navigation.pending?.messageKey).toBe("leaveDraft");
      expect(location.hash).toContain("&task=t");
      await act(async () => navigation.cancelLeave());
      await click();
      const accepted = navigation.location;
      await act(async () => navigation.discardAndLeave());
      expect(navigation.location).not.toBe(accepted);
      expect(discard).toHaveBeenCalledTimes(1);
      expect(location.hash).toContain("&task=t");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);
