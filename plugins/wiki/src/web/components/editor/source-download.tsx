/** Download authorized original or unsupported source without parsing or rewriting it. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { Download } from "lucide-react";
import { useWikiT } from "../../hooks/use-wiki-t.js";

/** Offer the complete authorized source, including metadata and unsupported body syntax. */
export function SourceDownload({
  source,
  revision,
  original = false,
}: {
  source: string;
  revision?: number;
  original?: boolean;
}) {
  const t = useWikiT();
  const label = t(original ? "editorDownloadOriginalSource" : "editorDownloadSource");
  /** Keep the object URL alive until the browser has started its user-triggered download. */
  function download() {
    const url = URL.createObjectURL(new Blob([source], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `wiki-source${revision === undefined ? "" : `-r${revision}`}${original ? "-original" : ""}.md`;
    link.click();
    const revoke = URL.revokeObjectURL.bind(URL);
    setTimeout(() => revoke(url), 2000);
  }
  return (
    <Button type="button" size="sm" variant="outline" aria-label={label} onClick={download}>
      <Download size={14} aria-hidden="true" /> {label}
    </Button>
  );
}
