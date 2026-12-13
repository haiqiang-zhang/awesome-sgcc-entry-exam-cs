import {
  useSyncExternalStore,
  useCallback,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Button as UiButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { controlStyle, type ControlStyle } from "./style";

type ActionProps = Omit<ComponentProps<"button">, "color"> & {
  component?: "a" | "label";
  href?: string;
  target?: string;
  rel?: string;
  download?: boolean | string;
  color?: string;
  size?: "small" | "medium" | "large";
  variant?: "contained" | "outlined" | "text";
  startIcon?: ReactNode;
  endIcon?: ReactNode;
  fullWidth?: boolean;
  sx?: ControlStyle;
};
export function Button({
  component,
  href,
  target,
  rel,
  download,
  color,
  variant,
  size,
  children,
  startIcon,
  endIcon,
  fullWidth,
  sx,
  className,
  style,
  disabled,
  ...props
}: ActionProps) {
  const form =
    variant === "contained"
      ? color === "error"
        ? "destructive"
        : "default"
      : variant === "outlined"
        ? "outline"
        : "ghost";
  const content = (
    <>
      {startIcon}
      {children}
      {endIcon}
    </>
  );
  const appearance = {
    variant: form,
    size: size === "small" ? "sm" : size === "large" ? "lg" : "default",
    className: cn(
      fullWidth && "w-full",
      color === "error" && form !== "destructive" && "text-destructive",
      className,
    ),
    style: { ...controlStyle(sx), ...style },
  } as const;
  if (component === "label")
    return (
      <UiButton {...appearance} asChild>
        <label aria-disabled={disabled} {...(props as ComponentProps<"label">)}>
          {content}
        </label>
      </UiButton>
    );
  if (component === "a" || href)
    return (
      <UiButton {...appearance} asChild>
        <a
          href={disabled ? undefined : href}
          target={target}
          rel={rel}
          download={download}
          aria-disabled={disabled || undefined}
          {...(props as ComponentProps<"a">)}
        >
          {content}
        </a>
      </UiButton>
    );
  return (
    <UiButton type="button" {...props} {...appearance} disabled={disabled}>
      {content}
    </UiButton>
  );
}
export function IconButton({
  size,
  color,
  className,
  ...props
}: Omit<ActionProps, "variant" | "component">) {
  return (
    <UiButton
      type="button"
      variant="ghost"
      size={size === "small" ? "icon-sm" : "icon"}
      className={cn(color === "error" && "text-destructive", className)}
      {...props}
    />
  );
}
export function ButtonBase(props: ComponentProps<"button">) {
  return <button type="button" {...props} />;
}

type BadgeProps = Omit<ComponentProps<"span">, "color"> & {
  component?: "span" | "div";
  label: ReactNode;
  icon?: ReactNode;
  onDelete?: () => void;
  size?: "small" | "medium";
  color?: string;
  variant?: "outlined" | "filled";
  sx?: ControlStyle;
};
export function Chip({
  component,
  label,
  icon,
  color,
  variant,
  onClick,
  onDelete,
  size,
  className,
  sx,
  style,
  ...props
}: BadgeProps) {
  const selected =
    variant === "outlined"
      ? "outline"
      : color === "error"
        ? "destructive"
        : "secondary";
  const badgeProps = {
    variant: selected,
    className: cn(
      color === "success" && "text-[var(--correct)]",
      color === "warning" && "text-[var(--warning)]",
      color === "error" && variant === "outlined" && "text-destructive",
      className,
    ),
    style: { ...controlStyle(sx), ...style },
  } as const;
  const content = (
    <>
      {icon}
      {label}
      {onDelete && <X aria-hidden="true" />}
    </>
  );
  if (onClick || onDelete)
    return (
      <Badge {...badgeProps} asChild>
        <button
          {...(props as ComponentProps<"button">)}
          type="button"
          onClick={onClick ?? onDelete}
        >
          {content}
        </button>
      </Badge>
    );
  return (
    <Badge {...badgeProps} {...props}>
      {content}
    </Badge>
  );
}
type GroupProps<T extends string> = {
  value: T;
  onChange: (event: null, value: T | null) => void;
  disabled?: boolean;
  size?: string;
  exclusive?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
};
export function ToggleButtonGroup<T extends string>({
  value,
  onChange,
  exclusive,
  fullWidth,
  size,
  className,
  ...props
}: GroupProps<T>) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => onChange(null, (v || null) as T | null)}
      size={size === "small" ? "sm" : "default"}
      data-layout={fullWidth ? "fullWidth" : undefined}
      className={cn("segmented-options", className)}
      {...props}
    />
  );
}
export function ToggleButton({
  className,
  ...props
}: ComponentProps<typeof ToggleGroupItem>) {
  return (
    <ToggleGroupItem className={cn("segmented-option", className)} {...props} />
  );
}
export function useMediaQuery(query: string, _options?: { noSsr?: boolean }) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
