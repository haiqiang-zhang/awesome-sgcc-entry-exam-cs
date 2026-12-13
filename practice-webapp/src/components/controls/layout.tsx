import {
  useEffect,
  type ComponentProps,
  type ReactNode,
  type MouseEvent,
} from "react";
import {
  CheckCircle2,
  CircleAlert,
  Info,
  TriangleAlert,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Alert as UiAlert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import {
  Pagination as Pager,
  PaginationContent,
  PaginationItem,
  PaginationEllipsis,
} from "@/components/ui/pagination";
import { cn } from "@/lib/utils";
import { controlStyle, type ControlStyle } from "./style";

export function Alert({
  severity = "info",
  action,
  children,
  variant,
  onClose,
  sx,
  className,
  style,
  ...props
}: ComponentProps<"div"> & {
  severity?: "info" | "warning" | "error" | "success";
  variant?: string;
  onClose?: () => void;
  action?: ReactNode;
  sx?: ControlStyle;
}) {
  const Icon = {
    info: Info,
    warning: TriangleAlert,
    error: CircleAlert,
    success: CheckCircle2,
  }[severity];
  return (
    <UiAlert
      {...props}
      style={{ ...controlStyle(sx), ...style }}
      variant={severity === "error" ? "destructive" : "default"}
      className={cn(className)}
    >
      <Icon
        aria-hidden="true"
        className={
          severity === "warning"
            ? "text-[var(--warning)]"
            : severity === "success"
              ? "text-[var(--correct)]"
              : undefined
        }
      />
      <AlertDescription className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {action && (
          <div className="flex flex-wrap items-center gap-1">{action}</div>
        )}
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="关闭"
          >
            <X />
          </Button>
        )}
      </AlertDescription>
    </UiAlert>
  );
}
export function Snackbar({
  open,
  children,
  message,
  onClose,
  autoHideDuration,
  anchorOrigin,
}: {
  open: boolean;
  children?: ReactNode;
  message?: ReactNode;
  onClose?: () => void;
  autoHideDuration?: number;
  anchorOrigin?: { vertical: string; horizontal: string };
}) {
  useEffect(() => {
    if (!open || !autoHideDuration || !onClose) return;
    const id = setTimeout(onClose, autoHideDuration);
    return () => clearTimeout(id);
  }, [open, autoHideDuration, onClose]);
  if (!open) return null;
  return (
    <div
      className={cn(
        "fixed left-1/2 z-[100] w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg bg-popover text-popover-foreground shadow-md",
        anchorOrigin?.vertical === "top"
          ? "top-[max(1rem,env(safe-area-inset-top))]"
          : "bottom-[max(5rem,env(safe-area-inset-bottom))]",
      )}
    >
      {children ?? (
        <div role="status" className="rounded-lg border px-4 py-2 text-sm">
          {message}
        </div>
      )}
    </div>
  );
}
export function LinearProgress({
  value,
  variant,
  sx,
  style,
  className,
  ...props
}: ComponentProps<"div"> & {
  value?: number;
  variant?: string;
  sx?: ControlStyle;
}) {
  return (
    <Progress
      {...props}
      style={{ ...controlStyle(sx), ...style }}
      value={value}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        value === undefined && "animate-pulse [&>[data-slot]]:!translate-x-0",
        className,
      )}
    />
  );
}
export function CircularProgress({
  size = 24,
  color,
  className,
}: {
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <Spinner
      className={className}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label="加载中"
    />
  );
}
export function Collapse({
  in: open,
  children,
  unmountOnExit,
}: {
  in: boolean;
  children: ReactNode;
  unmountOnExit?: boolean;
}) {
  return (
    <Collapsible open={open}>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
export function Box({
  component: Tag = "div",
  children,
  ...props
}: {
  component?: "div" | "fieldset";
  children?: ReactNode;
  className?: string;
}) {
  return <Tag {...props}>{children}</Tag>;
}
export function Pagination({
  count,
  page,
  disabled,
  onChange,
  size,
  color,
  shape,
  className,
  ...props
}: {
  count: number;
  page: number;
  disabled?: boolean;
  onChange: (event: MouseEvent<HTMLButtonElement>, page: number) => void;
  color?: string;
  shape?: string;
  size?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const visible = Array.from(new Set([1, page - 1, page, page + 1, count]))
    .filter((n) => n >= 1 && n <= count)
    .sort((a, b) => a - b);
  const pageButton = (
    target: number,
    label: string,
    content: ReactNode,
    off = false,
  ) => (
    <PaginationItem key={label}>
      <Button
        type="button"
        variant={target === page && !off ? "outline" : "ghost"}
        size="icon-sm"
        aria-label={label}
        aria-current={target === page && !off ? "page" : undefined}
        disabled={disabled || off}
        onClick={(e) => onChange(e, target)}
      >
        {content}
      </Button>
    </PaginationItem>
  );
  return (
    <Pager className={className} aria-label="分页" {...props}>
      <PaginationContent>
        {pageButton(page - 1, "上一页", <ChevronLeft />, page <= 1)}
        {visible.flatMap((n, i) => [
          i > 0 && n - visible[i - 1] > 1 ? (
            <PaginationItem key={"skip" + n}>
              <PaginationEllipsis />
            </PaginationItem>
          ) : null,
          pageButton(n, n === page ? `第 ${n} 页` : `转到第 ${n} 页`, n),
        ])}
        {pageButton(page + 1, "下一页", <ChevronRight />, page >= count)}
      </PaginationContent>
    </Pager>
  );
}
