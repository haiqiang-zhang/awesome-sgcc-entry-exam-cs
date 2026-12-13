import {
  Children,
  cloneElement,
  isValidElement,
  useRef,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
  type AriaAttributes,
} from "react";
import * as DialogUI from "@/components/ui/dialog";
import * as TabsUI from "@/components/ui/tabs";
import * as TooltipUI from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface DialogProps extends AriaAttributes {
  open: boolean;
  onClose?: () => void;
  fullWidth?: boolean;
  fullScreen?: boolean;
  maxWidth?: "xs" | "sm" | "md" | "lg" | "xl";
  children: ReactNode;
  className?: string;
}

const dialogWidths = { xs: 444, sm: 600, md: 900, lg: 1200, xl: 1536 };

export function Dialog({
  open,
  onClose,
  fullScreen,
  maxWidth = "sm",
  children,
  className,
  fullWidth,
  ...aria
}: DialogProps) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DialogUI.Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
    >
      <DialogUI.DialogContent
        {...aria}
        aria-describedby={undefined}
        showCloseButton={false}
        data-full-screen={fullScreen || undefined}
        className={cn("dialog-panel", className)}
        style={{
          width: fullScreen
            ? "100%"
            : fullWidth
              ? "min(calc(100% - 32px), 100%)"
              : undefined,
          maxWidth: fullScreen ? "100%" : dialogWidths[maxWidth],
        }}
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement)
            opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus({ preventScroll: true });
          }
        }}
      >
        {children}
      </DialogUI.DialogContent>
    </DialogUI.Dialog>
  );
}

export function DialogTitle({
  component,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & { component?: "div" }) {
  return component === "div" ? (
    <DialogUI.DialogTitle asChild {...props}>
      <div className={cn("dialog-heading", className)}>{children}</div>
    </DialogUI.DialogTitle>
  ) : (
    <DialogUI.DialogTitle
      {...props}
      className={cn("dialog-heading", className)}
    >
      {children}
    </DialogUI.DialogTitle>
  );
}

export function DialogContent({
  dividers,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  dividers?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      {...props}
      data-dividers={dividers || undefined}
      className={cn("dialog-body", className)}
    />
  );
}

export function DialogActions({
  disableSpacing,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  disableSpacing?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <DialogUI.DialogFooter
      {...props}
      data-compact={disableSpacing || undefined}
      className={cn("dialog-footer", className)}
    />
  );
}

interface TooltipProps {
  title: ReactNode;
  children: ReactElement<AriaAttributes>;
  placement?: "right" | "top" | "bottom" | "left";
  describeChild?: boolean;
  disableInteractive?: boolean;
  slotProps?: { tooltip?: { className?: string } };
}

export function Tooltip({
  title,
  placement = "bottom",
  children,
  describeChild,
  disableInteractive,
  slotProps,
}: TooltipProps) {
  if (!title) return children;
  const child =
    typeof title === "string" && !describeChild && !children.props["aria-label"]
      ? cloneElement(children, { "aria-label": title })
      : children;
  return (
    <TooltipUI.Tooltip disableHoverableContent={disableInteractive}>
      <TooltipUI.TooltipTrigger asChild>{child}</TooltipUI.TooltipTrigger>
      <TooltipUI.TooltipContent
        side={placement}
        className={slotProps?.tooltip?.className}
      >
        {title}
      </TooltipUI.TooltipContent>
    </TooltipUI.Tooltip>
  );
}

type TabValue = string | number;
interface TabProps {
  label: ReactNode;
  count?: number;
  value?: TabValue;
  disabled?: boolean;
}

export function Tab({ label, count, value, disabled }: TabProps) {
  return (
    <TabsUI.TabsTrigger
      value={String(value)}
      disabled={disabled}
      className="segmented-option"
    >
      {label}
      {count !== undefined && (
        <span className="segmented-count">
          <span className="sr-only"> · </span>
          {count}
        </span>
      )}
    </TabsUI.TabsTrigger>
  );
}

export function Tabs<T extends TabValue>({
  value,
  onChange,
  children,
  className,
  variant,
  scrollButtons: _scrollButtons,
  ...aria
}: AriaAttributes & {
  value: T;
  onChange: (event: null, value: T) => void;
  children: ReactNode;
  className?: string;
  variant?: "scrollable" | "standard" | "fullWidth";
  scrollButtons?: "auto" | boolean;
}) {
  const tabs = Children.toArray(children).filter(
    (child): child is ReactElement<TabProps> => isValidElement<TabProps>(child),
  );
  const options = tabs.map((tab, i) => tab.props.value ?? i);
  return (
    <TabsUI.Tabs
      value={String(value)}
      onValueChange={(next) => {
        const index = options.findIndex((item) => String(item) === next);
        if (index >= 0) onChange(null, options[index] as T);
      }}
      className={cn("app-tabs", className)}
    >
      <TabsUI.TabsList
        {...aria}
        data-layout={variant}
        className="segmented-options"
      >
        {tabs.map((tab, i) => cloneElement(tab, { value: options[i] }))}
      </TabsUI.TabsList>
    </TabsUI.Tabs>
  );
}
