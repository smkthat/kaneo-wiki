import type { PlainKeys } from "../../../../shared/i18n/locale.js";
import { Dialog } from "@base-ui/react/dialog";
import { Button, Input, Label } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import type { Editor, JSONContent } from "@tiptap/core";
import { Paperclip } from "lucide-react";
import { useId, useRef, useState } from "react";
import { WikiSelect } from "../../panel-controls.js";
import { remoteSource, webURL } from "./sources.js";
import type { mediaTranslations } from "./translations.js";
import { insertFiles } from "./events.js";

export type MediaKey = PlainKeys<(typeof mediaTranslations)["en-US"]>;

const types = [
  { value: "image", label: "mediaImage" },
  { value: "audio", label: "mediaAudio" },
  { value: "video", label: "mediaVideo" },
  { value: "youtube", label: "mediaYouTube" },
  { value: "twitch", label: "mediaTwitch" },
  { value: "embedBlock", label: "mediaEmbed" },
  { value: "file", label: "mediaFile" },
] satisfies { value: string; label: MediaKey }[];

export function mediaContent(type: string, src: string, title: string): JSONContent {
  if (type === "image") return { type, attrs: { src, alt: title } };
  if (type === "embedBlock") return { type, attrs: { url: src, mode: "embed" } };
  return { type, attrs: { src, title: title || null } };
}

export function MediaPicker({
  editor,
  initial,
  canUpload,
  close,
}: {
  editor: Editor;
  initial: string;
  canUpload: boolean;
  close: () => void;
}) {
  const t = useWikiT();
  const [type, setType] = useState(types.some((item) => item.value === initial) ? initial : "image");
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [problem, setProblem] = useState<MediaKey | "">("");
  const urlId = useId();
  const labelId = useId();
  const url = webURL(address.trim());
  const source = url && remoteSource(type, url);
  const uploadRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="wiki-panel-dialog-backdrop" />
        <Dialog.Viewport className="wiki-panel-dialog-viewport">
          <Dialog.Popup className="wiki-panel-dialog-popup" finalFocus={() => !editor.isDestroyed && editor.view.dom}>
            <div className="wiki-panel-dialog-header">
              <Dialog.Title className="wiki-panel-dialog-title">{t("mediaPicker")}</Dialog.Title>
            </div>
            <form
              className="wiki-panel-dialog-form"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (type === "file") return;
                if (!url || !source) {
                  setProblem("mediaInvalidUrl");
                  return;
                }
                if (
                  !editor.isDestroyed &&
                  editor.isEditable &&
                  editor
                    .chain()
                    .focus()
                    .insertContent(mediaContent(type, url.href, label.trim()))
                    .run()
                )
                  close();
                else setProblem("mediaInvalidPosition");
              }}
            >
              <div className="wiki-panel-dialog-body">
                <WikiSelect
                  label={t("mediaType")}
                  value={type}
                  onChange={(value) => {
                    if (value) setType(value);
                    setProblem("");
                  }}
                  options={types.map(({ value, label }) => ({
                    value,
                    label: t(label),
                  }))}
                />
                {type !== "file" && (
                  <>
                    <div className="wiki-panel-field">
                      <Label htmlFor={urlId}>{t("mediaUrl")}</Label>
                      <Input
                        id={urlId}
                        type="url"
                        required
                        placeholder="https://"
                        value={address}
                        onChange={(event) => {
                          setAddress(event.target.value);
                          setProblem("");
                        }}
                      />
                    </div>
                    {type !== "embedBlock" && (
                      <div className="wiki-panel-field">
                        <Label htmlFor={labelId}>{type === "image" ? t("mediaAlt") : t("mediaTitle")}</Label>
                        <Input
                          id={labelId}
                          maxLength={240}
                          value={label}
                          onChange={(event) => setLabel(event.target.value)}
                        />
                      </div>
                    )}
                    <Dialog.Description className="wiki-panel-dialog-description">
                      {source ? t("mediaConsentHost", { host: source.host }) : t("mediaConsent")}
                    </Dialog.Description>
                  </>
                )}
                {["image", "audio", "video", "file"].includes(type) &&
                  (canUpload ? (
                    <>
                      <input
                        type="file"
                        aria-label={t("mediaChooseFiles")}
                        multiple
                        hidden
                        ref={uploadRef}
                        accept={type === "file" ? undefined : `${type}/*`}
                        onChange={(event) => {
                          const files = Array.from(event.currentTarget.files ?? []);
                          if (!files.length) return;
                          insertFiles(editor, files, editor.state.selection.from);
                          close();
                        }}
                      />
                      <Button
                        className="wiki-media-upload"
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => uploadRef.current?.click()}
                      >
                        <Paperclip size={14} aria-hidden="true" /> {t("mediaUpload")}
                      </Button>
                    </>
                  ) : (
                    <p className="wiki-panel-dialog-description">{t("mediaSaveFirst")}</p>
                  ))}
                {problem && (
                  <div role="alert" className="wiki-panel-error">
                    {t(problem)}
                  </div>
                )}
              </div>
              <div className="wiki-panel-dialog-footer">
                <Button type="button" size="sm" variant="outline" onClick={close}>
                  {t("mediaCancel")}
                </Button>
                {type !== "file" && (
                  <Button type="submit" size="sm">
                    {t("mediaInsert")}
                  </Button>
                )}
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
