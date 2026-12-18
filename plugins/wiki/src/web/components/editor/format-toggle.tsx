import { Button } from "@kaneo/plugin-sdk/ui";
import type { ReactNode } from "react";

export function Toggle({
  className,
  active,
  label,
  run,
  children,
}: {
  className?: string;
  active?: boolean;
  label: string;
  run: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      className={className}
      size="icon-xs"
      type="button"
      aria-label={label}
      title={label}
      variant="ghost"
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {children}
    </Button>
  );
}
