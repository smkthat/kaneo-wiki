/** Insert uploaded files and media into an editable page. */
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import type { Editor, JSONContent } from "@tiptap/core";
import { X } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import type { Asset } from "../../../../domain/assets.js";
import { assetDownloadPath, MAX_FILE_BYTES, useAssetUpload } from "../../materials/page-assets.js";
import type { WikiScope } from "../../../lib/wiki-data.js";
import { MediaContext } from "./views.js";
import { MediaPicker, mediaContent, type MediaKey } from "./picker.js";
import { filesEvent, pickerEvent } from "./events.js";

export { insertFiles, openMediaPicker } from "./events.js";

/** Embed recognized media and keep other MIME types as download links. */
function attachmentContent(asset: Asset, projectId: string, pageId: string) {
  const url = assetDownloadPath(projectId, pageId, asset.id);
  const kind = asset.mimeType.split("/")[0];
  if (kind === "image" || kind === "audio" || kind === "video") {
    return mediaContent(kind, url, asset.filename);
  }
  return {
    type: "paragraph",
    content: [
      {
        type: "text",
        text: asset.filename,
        marks: [{ type: "link", attrs: { href: url } }],
      },
    ],
  };
}

type Upload = (file: File) => Promise<JSONContent>;

function ConnectedTools({ editor, scope, pageId }: { editor: Editor; scope: WikiScope; pageId: string }) {
  const { mutateAsync } = useAssetUpload(scope, pageId);
  return (
    <Tools
      editor={editor}
      upload={async (file) => attachmentContent(await mutateAsync(file), scope.projectId, pageId)}
    />
  );
}

function Tools({ editor, upload }: { editor: Editor; upload?: Upload }) {
  const t = useWikiT();
  const [open, setOpen] = useState("");
  const [error, setError] = useState<MediaKey | "">("");
  const [pending, setPending] = useState(0);
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  useEffect(() => {
    const surface = editor.view.dom;
    let stopped = false;
    function onPicker(event: Event) {
      setOpen((event as CustomEvent<string>).detail);
    }
    async function onFiles(event: Event) {
      const send = uploadRef.current;
      if (!send) {
        setError("mediaSaveFirst");
        return;
      }
      const { files, pos } = (event as CustomEvent<{ files: File[]; pos: number }>).detail;
      if (files.some((file) => !file.size || file.size > MAX_FILE_BYTES)) {
        setError("mediaInvalidFile");
        return;
      }
      setError("");
      setPending((count) => count + files.length);
      // Track the insertion point across edits instead of replacing the current selection on completion.
      let target = pos;
      const map: Parameters<typeof editor.on<"transaction">>[1] = ({ transaction }) => {
        if (target < 0) return;
        const result = transaction.mapping.mapResult(target);
        target = result.deletedAcross ? -1 : result.pos;
      };
      editor.on("transaction", map);
      let remaining = files.length;
      try {
        for (const file of files) {
          if (stopped || editor.isDestroyed || !editor.isEditable) break;
          const content = await send(file);
          if (stopped || editor.isDestroyed || !editor.isEditable) break;
          remaining--;
          setPending((count) => count - 1);
          if (
            target < 0 ||
            !editor.commands.insertContentAt(target, content, {
              updateSelection: false,
            })
          ) {
            setError("mediaPositionChanged");
            break;
          }
        }
      } catch {
        if (!stopped) setError("mediaUploadFailed");
      } finally {
        editor.off("transaction", map);
        if (!stopped && remaining) setPending((count) => count - remaining);
      }
    }
    surface.addEventListener(pickerEvent, onPicker);
    surface.addEventListener(filesEvent, onFiles);
    return () => {
      stopped = true;
      surface.removeEventListener(pickerEvent, onPicker);
      surface.removeEventListener(filesEvent, onFiles);
    };
  }, [editor]);

  return (
    <>
      {open && <MediaPicker editor={editor} initial={open} canUpload={!!upload} close={() => setOpen("")} />}
      {pending > 0 && (
        <div role="status" className="wiki-media-missing">
          <Spinner /> {t("mediaUploading", { count: pending })}
        </div>
      )}
      {error && (
        <div role="alert" className="wiki-media-missing wiki-panel-error">
          {t(error)}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t("mediaDismissError")}
            onClick={() => setError("")}
          >
            <X size={14} aria-hidden="true" />
          </Button>
        </div>
      )}
    </>
  );
}

export function MediaTools({ editor }: { editor: Editor }) {
  const { scope, pageId, revision } = useContext(MediaContext);
  return scope && pageId && revision === undefined ? (
    <ConnectedTools
      key={JSON.stringify([scope.userId, scope.workspaceId, scope.projectId, pageId])}
      editor={editor}
      scope={scope}
      pageId={pageId}
    />
  ) : (
    <Tools editor={editor} />
  );
}
