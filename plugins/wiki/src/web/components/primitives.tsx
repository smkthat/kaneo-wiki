import { Button, type ButtonProps, Skeleton, Spinner } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../hooks/use-wiki-t.js";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Ellipsis,
  FileText,
  FolderInput,
  History,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode, Ref } from "react";

const icons = {
  arrowUpRight: ArrowUpRight,
  book: BookOpen,
  check: Check,
  chevron: ChevronRight,
  chevrons: ChevronsUpDown,
  file: FileText,
  history: History,
  link: Link2,
  more: Ellipsis,
  move: FolderInput,
  pencil: Pencil,
  plus: Plus,
  search: Search,
  trash: Trash2,
  warning: TriangleAlert,
};

export function WikiIcon({ name, className = "wiki-icon" }: { name: keyof typeof icons; className?: string }) {
  const Icon = icons[name];
  return <Icon aria-hidden="true" className={className} size={16} />;
}

export function WikiLogo({ className }: { className?: string }) {
  return <WikiIcon name="book" className={className} />;
}

export function WikiButton({
  primary,
  variant = primary ? "default" : "outline",
  size = "sm",
  className,
  ...props
}: ButtonProps & { primary?: boolean; ref?: Ref<HTMLButtonElement> }) {
  return (
    <Button
      className={className ? `wiki-button ${className}` : "wiki-button"}
      size={size}
      variant={variant}
      {...props}
    />
  );
}

export function LoadState({
  error,
  retry,
  skeleton,
}: {
  error?: boolean;
  retry?: () => void;
  skeleton?: "document" | "list";
}) {
  const t = useWikiT();
  if (error) {
    return (
      <div className="wiki-load-error">
        <p className="wiki-feedback" role="alert">
          <WikiIcon name="warning" />
          {t("loadError")}
        </p>
        {retry ? (
          <WikiButton type="button" onClick={retry}>
            {t("retry")}
          </WikiButton>
        ) : null}
      </div>
    );
  }

  return (
    <div className={skeleton ? `wiki-skeleton wiki-skeleton-${skeleton}` : "wiki-feedback"} role="status">
      <span className={skeleton ? "wiki-visually-hidden" : undefined}>{t("loading")}</span>
      {skeleton ? (
        <div aria-hidden="true" className="wiki-skeleton-lines">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>
      ) : (
        <span aria-hidden="true">
          <Spinner className="wiki-icon" />
        </span>
      )}
    </div>
  );
}

export function WikiEmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="wiki-empty-document">
      <div className="wiki-empty-media">
        <WikiIcon name="book" />
      </div>
      <h1 tabIndex={-1}>{title}</h1>
      <p>{description}</p>
      {children}
    </div>
  );
}
