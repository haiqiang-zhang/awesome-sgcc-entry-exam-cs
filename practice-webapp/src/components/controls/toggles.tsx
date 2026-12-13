import {
  cloneElement,
  useId,
  type AriaAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { Checkbox as CheckboxUI } from "@/components/ui/checkbox";
import { Switch as SwitchUI } from "@/components/ui/switch";
import * as RadioUI from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface ToggleProps extends AriaAttributes {
  id?: string;
  size?: "small" | "medium";
  value?: string;
  disabled?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  name?: string;
  required?: boolean;
  slotProps?: { input?: AriaAttributes };
  onChange?: (
    event: { target: { checked: boolean } },
    checked: boolean,
  ) => void;
}
export function Checkbox({
  size: _size,
  onChange,
  slotProps,
  ...props
}: ToggleProps) {
  return (
    <CheckboxUI
      {...props}
      {...slotProps?.input}
      onCheckedChange={(value) => {
        const checked = value === true;
        onChange?.({ target: { checked } }, checked);
      }}
    />
  );
}
export function Switch({
  size: _size,
  onChange,
  slotProps,
  ...props
}: ToggleProps) {
  return (
    <SwitchUI
      {...props}
      {...slotProps?.input}
      onCheckedChange={(checked) =>
        onChange?.({ target: { checked } }, checked)
      }
    />
  );
}
export function Radio({
  size: _size,
  value = "",
  ...props
}: Pick<ToggleProps, "id" | "size" | "value" | "disabled">) {
  return <RadioUI.RadioGroupItem value={value} {...props} />;
}
export function RadioGroup({
  onChange,
  ...props
}: AriaAttributes & {
  children: ReactNode;
  value: string;
  onChange?: (event: { target: { value: string } }, value: string) => void;
}) {
  return (
    <RadioUI.RadioGroup
      {...props}
      onValueChange={(value) => onChange?.({ target: { value } }, value)}
    />
  );
}
export function FormControlLabel({
  control,
  label,
  labelPlacement = "end",
  disabled,
  className,
  value,
}: {
  control: ReactElement<ToggleProps>;
  label: ReactNode;
  labelPlacement?: "start" | "end";
  disabled?: boolean;
  className?: string;
  value?: string;
}) {
  const instance = useId();
  const id = control.props.id ?? instance;
  const labelId = id + "-label";
  return (
    <div
      className={cn("control-switch-label", className)}
      data-placement={labelPlacement}
    >
      {cloneElement(control, {
        id,
        disabled: disabled || control.props.disabled,
        value: value ?? control.props.value,
        "aria-labelledby":
          control.props["aria-label"] ||
          control.props.slotProps?.input?.["aria-label"]
            ? undefined
            : labelId,
      })}
      <Label htmlFor={id} id={labelId} className="control-label-text">
        {label}
      </Label>
    </div>
  );
}
