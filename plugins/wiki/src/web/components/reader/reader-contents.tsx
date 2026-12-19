import { useMaterials } from "../materials/materials-section.js";

import { useWikiT } from "../../hooks/use-wiki-t.js";

import { WikiButton } from "../primitives.js";

export function ReaderContents({
  materials,
  outline,
}: {
  materials: ReturnType<typeof useMaterials>;
  outline: ReturnType<typeof import("../../hooks/use-reader-headings.js").useReaderHeadings>;
}) {
  const { headings, activeId, goToHeading, materialsHeading, visibleSections, materialHeading } = outline;
  const t = useWikiT();
  const sectionLabels = {
    documents: t("linkedDocuments"),
    tasks: t("linkedTasks"),
    attachments: t("attachments"),
  };
  const tocBaseLevel = Math.min(2, ...headings.map(({ element }) => Number(element.tagName.slice(1))));
  return (
    <ul className="wiki-list wiki-toc-list">
      {headings.map(({ element: heading, id }) => (
        <li key={id}>
          <WikiButton
            className="wiki-toc-link"
            style={{
              paddingInlineStart: `${0.375 + (Number(heading.tagName.slice(1)) - tocBaseLevel) * 0.625}rem`,
            }}
            aria-current={activeId === id ? "location" : undefined}
            onClick={() => goToHeading(heading, id)}
            size="xs"
            variant="ghost"
          >
            {heading.textContent}
          </WikiButton>
        </li>
      ))}
      <li>
        <WikiButton
          className="wiki-toc-link"
          style={{
            paddingInlineStart: `${0.375 + (2 - tocBaseLevel) * 0.625}rem`,
          }}
          aria-current={activeId === "materials" ? "location" : undefined}
          onClick={() => {
            if (materialsHeading.current) goToHeading(materialsHeading.current, "materials");
          }}
          size="xs"
          variant="ghost"
        >
          {t("materials")}
        </WikiButton>
        {visibleSections.length > 0 && (
          <ul className="wiki-list wiki-toc-list">
            {visibleSections.map((kind) => (
              <li key={kind}>
                <WikiButton
                  className="wiki-toc-link"
                  style={{
                    paddingInlineStart: `${0.375 + (3 - tocBaseLevel) * 0.625}rem`,
                  }}
                  aria-current={activeId === kind ? "location" : undefined}
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    materials.setOpen(kind, true);
                    requestAnimationFrame(() => {
                      const heading = materialHeading(kind);
                      if (heading) goToHeading(heading, kind);
                    });
                  }}
                >
                  {sectionLabels[kind]}
                </WikiButton>
              </li>
            ))}
          </ul>
        )}
      </li>
    </ul>
  );
}
