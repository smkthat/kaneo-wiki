import { materialKinds, useMaterials, type MaterialKind } from "../components/materials/materials-section.js";
import { useCallback, useMemo, useEffect, useRef, useState } from "react";
import { activeTocIndex, materialTocKinds } from "../lib/toc-position.js";

export function useReaderHeadings(
  materials: ReturnType<typeof useMaterials>,
  {
    showPage,
    showMaterials,
    compact,
    materialPanelId,
    setTab,
  }: ReturnType<typeof import("./use-reader-tabs.js").useReaderTabs>,
) {
  const sectionHeadings = useRef<HTMLDivElement>(null);
  const visibleSections = useMemo(() => materialTocKinds(materialKinds, materials.sections), [materials.sections]);
  const materialHeading = useCallback((kind: MaterialKind) => {
    return sectionHeadings.current?.querySelector<HTMLElement>(`[data-material-kind="${kind}"] h3`) ?? null;
  }, []);
  const materialsHeading = useRef<HTMLHeadingElement>(null);
  const [activeId, setActiveId] = useState<number | "materials" | MaterialKind | null>(null);
  const [headings, setHeadings] = useState<{ element: HTMLElement; id: number }[]>([]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = body.current;
    if (!element) {
      setHeadings([]);
      return;
    }
    const ids = new WeakMap<HTMLElement, number>();
    let nextId = 0;
    const readHeadings = () =>
      setHeadings(
        Array.from(element.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"), (element) => {
          let id = ids.get(element);
          if (id === undefined) {
            id = nextId++;
            ids.set(element, id);
          }
          return { element, id };
        }),
      );
    readHeadings();
    const observer = new MutationObserver(readHeadings);
    observer.observe(element, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const content = body.current,
      material = compact ? document.getElementById(materialPanelId) : materialsHeading.current;
    if (!content || !material) return;
    const targets = [
      ...(showPage ? headings : []),
      ...(showMaterials ? [{ element: material, id: "materials" as const }] : []),
      ...(showMaterials ? visibleSections : []).flatMap((kind) => {
        const element = materialHeading(kind);
        return element ? [{ element, id: kind }] : [];
      }),
    ];
    let frame = 0;
    function update() {
      frame = 0;
      let root: HTMLElement | null = content?.parentElement ?? null;
      while (root) {
        if (/auto|scroll/.test(getComputedStyle(root).overflowY) && root.scrollHeight > root.clientHeight + 1) break;
        root = root.parentElement;
      }
      const top = root?.getBoundingClientRect().top ?? 0;
      const atEnd = root
        ? root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const index = activeTocIndex(
        targets.map((target) => target.element.getBoundingClientRect().top),
        top + 48,
        atEnd,
      );
      setActiveId(targets[index]?.id ?? null);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    observer.observe(material);
    if (sectionHeadings.current) observer.observe(sectionHeadings.current);
    schedule();
    return () => {
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [headings, visibleSections, materialHeading, showPage, showMaterials, compact, materialPanelId]);
  function goToHeading(heading: HTMLElement, id: number | "materials" | MaterialKind) {
    if (compact && id === "materials") heading = document.getElementById(materialPanelId) ?? heading;
    const move = () => {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
      setActiveId(id);
    };
    if (compact) {
      setTab(typeof id === "number" ? "page" : "materials");
      requestAnimationFrame(move);
    } else move();
  }

  return { headings, sectionHeadings, materialHeading, materialsHeading, visibleSections, body, activeId, goToHeading };
}
