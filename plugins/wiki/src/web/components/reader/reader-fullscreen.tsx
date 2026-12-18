import { useT } from "@kaneo/plugin-sdk/web";

import type { Editor } from "@tiptap/core";
import { Maximize, Minimize } from "lucide-react";
import { useRef } from "react";

import { WikiButton } from "../../components.js";
import { usePageFullscreen } from "../../editor/page-fullscreen.js";

export function ReaderFullscreen({ editor }: { editor: Editor | null }) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const screen = usePageFullscreen(editor, trigger);
  const Icon = screen?.expanded ? Minimize : Maximize;
  const label = t(screen?.expanded ? "editorExitFullScreen" : "editorEnterFullScreen");
  return (
    <WikiButton
      ref={trigger}
      className="wiki-reader-fullscreen"
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      disabled={!screen}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        screen?.toggle();
      }}
    >
      <Icon size={15} aria-hidden="true" />
    </WikiButton>
  );
}
