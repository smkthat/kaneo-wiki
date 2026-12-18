import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { usePluginApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../../hooks/use-wiki-t.js";
import { useQuery } from "@tanstack/react-query";
import { type NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { ExternalLink, ImageOff, Play } from "lucide-react";
import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import { type WikiScope, wikiKey } from "../../../lib/wiki-data.js";
import { downloadPath, type MediaScope, remoteSource, webURL } from "./sources.js";

export const MediaContext = createContext<MediaScope>({});

export function MediaProvider({ children, ...scope }: MediaScope & { children: ReactNode }) {
  return <MediaContext.Provider value={scope}>{children}</MediaContext.Provider>;
}

function MissingMedia() {
  const t = useWikiT();
  return (
    <span className="wiki-media-missing">
      <ImageOff aria-hidden="true" size={15} /> {t("mediaUnavailable")}
    </span>
  );
}

type PlayerProps = {
  type: string;
  url: URL;
  label: string;
  captions?: string;
};

const captionLimit = 16 * 1024;
function captionURL(value: unknown) {
  if (typeof value !== "string" || !/^WEBVTT(\s|$)/.test(value)) return;
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > captionLimit) return;
  return `data:text/vtt;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function Player({ type, url, label, captions }: PlayerProps) {
  const t = useWikiT();
  const [failed, setFailed] = useState(false);
  const onError = () => setFailed(true);
  if (failed) return <MissingMedia />;
  if (type === "image") return <img src={url.href} alt={label} referrerPolicy="no-referrer" onError={onError} />;
  if (type === "audio" || type === "video") {
    const Element = type;
    return (
      <Element
        controls
        playsInline={type === "video"}
        aria-label={label || t(type === "audio" ? "mediaAudio" : "mediaVideo")}
        preload="metadata"
        src={url.href}
        onError={onError}
      >
        {captions && <track kind="captions" label={t("mediaCaptions")} src={captions} />}
      </Element>
    );
  }
  const trusted = ["www.youtube-nocookie.com", "player.twitch.tv", "clips.twitch.tv"].includes(url.hostname);
  return (
    <iframe
      src={url.href}
      title={label || url.hostname}
      sandbox={trusted ? "allow-scripts allow-same-origin allow-presentation" : "allow-scripts"}
      referrerPolicy={trusted ? "strict-origin-when-cross-origin" : "no-referrer"}
      allowFullScreen
    />
  );
}

function LocalMedia({
  scope,
  path,
  ...player
}: Omit<PlayerProps, "url"> & {
  scope: WikiScope;
  path: string;
}) {
  const t = useWikiT();
  const api = usePluginApi();
  const request = useQuery({
    queryKey: [...wikiKey(scope), "preview", path],
    queryFn: () => api.get<{ url: string }>(path),
    retry: false,
    gcTime: 0,
  });
  if (request.isPending)
    return (
      <span role="status" className="wiki-media-missing">
        <Spinner /> {t("mediaLoading")}
      </span>
    );
  const url = webURL(request.data?.url);
  if (request.isError || !url) return <MissingMedia />;
  return <Player {...player} url={url} key={url.href} />;
}

const loadLabels = new Map([
  ["image", "mediaLoadImage" as const],
  ["audio", "mediaLoadAudio" as const],
  ["video", "mediaLoadVideo" as const],
  ["youtube", "mediaLoadYouTube" as const],
  ["twitch", "mediaLoadTwitch" as const],
  ["embedBlock", "mediaLoadEmbed" as const],
]);

function RemoteMedia({
  type,
  url,
  label,
  captions,
  link,
}: PlayerProps & {
  link: boolean;
}) {
  const t = useWikiT();
  const [loaded, setLoaded] = useState(false);
  const player = link ? null : remoteSource(type, url);
  return (
    <>
      {loaded && player && <Player type={type} url={player} label={label} captions={captions} />}
      <div className="wiki-media-prompt">
        {player && !loaded && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setLoaded(true)}>
            <Play aria-hidden="true" size={14} />
            <span>{t(loadLabels.get(type) ?? "mediaLoadEmbed", { host: player.host })}</span>
          </Button>
        )}
        <a
          href={url.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("mediaOpen", { host: url.host })}
          title={url.href}
        >
          {label || url.host} <ExternalLink size={13} aria-hidden="true" />
        </a>
      </div>
    </>
  );
}

export function MediaView({ node, editor, updateAttributes, selected }: NodeViewProps) {
  const t = useWikiT();
  const location = useContext(MediaContext);
  const type = node.type.name;
  const src = String(node.attrs.src ?? node.attrs.url ?? "");
  const label = String(node.attrs.alt ?? node.attrs.title ?? "");
  const path = downloadPath(src, location);
  const remote = webURL(src);
  const width = Number(node.attrs.width) || undefined;
  const captions = captionURL(node.attrs.captions);
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const resizable = type !== "audio";
  return (
    <NodeViewWrapper className="wiki-media" data-selected={selected || undefined} contentEditable={false}>
      <div className="wiki-media-box" style={{ width }}>
        {path && location.scope && ["image", "audio", "video"].includes(type) ? (
          <LocalMedia scope={location.scope} path={path} type={type} label={label} captions={captions} />
        ) : remote ? (
          <RemoteMedia
            key={src}
            type={type}
            url={remote}
            label={label}
            captions={captions}
            link={node.attrs.mode === "link"}
          />
        ) : (
          <MissingMedia />
        )}
        {editor.isEditable && type !== "embedBlock" && (
          <div className="wiki-media-size">
            {resizable && (
              <>
                <input
                  aria-label={t("mediaWidth")}
                  type="range"
                  min={120}
                  max={1200}
                  step={10}
                  value={width ?? 720}
                  onChange={(event) => updateAttributes({ width: event.target.valueAsNumber })}
                />
                <Button type="button" variant="ghost" size="xs" onClick={() => updateAttributes({ width: null })}>
                  {t("mediaReset")}
                </Button>
              </>
            )}
            {(type === "audio" || type === "video") && (
              <>
                <input
                  type="file"
                  ref={input}
                  aria-label={t("mediaCaptionsFile")}
                  accept=".vtt,text/vtt"
                  hidden
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const value = file.size <= captionLimit ? await file.text().catch(() => "") : "";
                    if (!captionURL(value)) {
                      setInvalid(true);
                      return;
                    }
                    setInvalid(false);
                    if (!editor.isDestroyed && editor.isEditable && input.current)
                      updateAttributes({ captions: value });
                  }}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => (captions ? updateAttributes({ captions: null }) : input.current?.click())}
                >
                  {captions ? t("mediaRemoveCaptions") : t("mediaAddCaptions")}
                </Button>
                {invalid && <span role="alert">{t("mediaInvalidCaptions")}</span>}
              </>
            )}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}
