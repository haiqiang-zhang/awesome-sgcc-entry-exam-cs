import {
  useId,
  type AriaAttributes,
  type ReactElement,
  type ReactNode,
  type ComponentProps,
  type HTMLInputTypeAttribute,
  type Ref,
} from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MultipleChoice, Select, type ValueChange } from "./select";
import { controlStyle, type ControlStyle } from "./style";
import "./fields.css";

export {
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
} from "./select";
export {
  Checkbox,
  FormControlLabel,
  Radio,
  RadioGroup,
  Switch,
} from "./toggles";

export function InputAdornment({
  position,
  children,
}: {
  position: "start" | "end";
  children: ReactNode;
}) {
  return (
    <span className="field-adornment" data-position={position}>
      {children}
    </span>
  );
}

type NativeFieldProps = Pick<
  ComponentProps<"input">,
  | "min"
  | "max"
  | "step"
  | "maxLength"
  | "minLength"
  | "autoComplete"
  | "inputMode"
  | "pattern"
> &
  AriaAttributes;
interface TextFieldProps extends AriaAttributes {
  id?: string;
  name?: string;
  select?: boolean;
  size?: "small" | "medium";
  label?: ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  type?: HTMLInputTypeAttribute;
  onChange?: (event: ValueChange<string>) => void;
  className?: string;
  required?: boolean;
  multiline?: boolean;
  minRows?: number;
  maxRows?: number;
  disabled?: boolean;
  placeholder?: string;
  fullWidth?: boolean;
  helperText?: ReactNode;
  children?: ReactNode;
  sx?: ControlStyle;
  error?: boolean;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  slotProps?: {
    htmlInput?: NativeFieldProps;
    input?: {
      readOnly?: boolean;
      startAdornment?: ReactNode;
      endAdornment?: ReactNode;
    };
    inputLabel?: { shrink?: boolean };
    select?: { displayEmpty?: boolean };
  };
}

function FieldCaption({
  id,
  label,
  required,
}: {
  id: string;
  label: ReactNode;
  required?: boolean;
}) {
  return label ? (
    <Label id={id + "-label"} htmlFor={id} className="field-label">
      {label}
      {required && <span aria-hidden="true"> *</span>}
    </Label>
  ) : null;
}

export function TextField({
  id: providedId,
  select,
  label,
  name,
  value,
  defaultValue,
  onChange,
  fullWidth,
  multiline,
  minRows,
  maxRows,
  error,
  required,
  disabled,
  size: _size,
  type,
  className,
  helperText,
  placeholder,
  slotProps,
  sx,
  autoFocus,
  inputRef,
  children,
  ...aria
}: TextFieldProps) {
  const auto = useId();
  const id = providedId ?? auto;
  const options = slotProps?.input;
  const htmlInput = slotProps?.htmlInput;
  const describedBy =
    [helperText && id + "-help", aria["aria-describedby"]]
      .filter(Boolean)
      .join(" ") || undefined;
  const attributes = {
    ...aria,
    "aria-describedby": describedBy,
    "aria-invalid": error || undefined,
  };
  const native = {
    ...htmlInput,
    ...attributes,
    id,
    name,
    placeholder,
    required,
    disabled,
    autoFocus,
    readOnly: options?.readOnly,
    onChange,
    value,
    defaultValue,
  };
  const adorned = !!(options?.startAdornment || options?.endAdornment);
  return (
    <div
      className={cn("field", className)}
      data-full-width={fullWidth || undefined}
      style={controlStyle(sx)}
    >
      <FieldCaption id={id} label={label} required={required} />
      {select ? (
        <Select
          id={id}
          name={name}
          labelId={label ? id + "-label" : undefined}
          value={value === undefined ? undefined : String(value)}
          defaultValue={
            defaultValue === undefined ? undefined : String(defaultValue)
          }
          onChange={onChange}
          disabled={disabled}
          required={required}
          inputProps={{ ...htmlInput, ...attributes }}
        >
          {children}
        </Select>
      ) : multiline ? (
        <Textarea
          {...native}
          rows={minRows}
          className="field-input"
          style={
            maxRows
              ? { maxHeight: `calc(${maxRows} * 1.5em + 1em)` }
              : undefined
          }
        />
      ) : (
        <div className="field-control" data-adorned={adorned || undefined}>
          {options?.startAdornment}
          <Input
            {...native}
            ref={inputRef}
            type={type}
            className="field-input"
          />
          {options?.endAdornment}
        </div>
      )}
      {helperText && (
        <span className="field-help" id={id + "-help"}>
          {helperText}
        </span>
      )}
    </div>
  );
}

interface AutocompleteProps {
  multiple: boolean;
  disabled?: boolean;
  options: string[];
  value: string[];
  getOptionLabel: (id: string) => string;
  onChange: (event: null, selected: string[]) => void;
  renderInput: (
    params: Partial<TextFieldProps>,
  ) => ReactElement<TextFieldProps>;
}

export function Autocomplete({
  options,
  value,
  disabled,
  getOptionLabel,
  onChange,
  renderInput,
}: AutocompleteProps) {
  const id = useId();
  const { label, helperText } = renderInput({ id }).props;
  return (
    <div className="field">
      <FieldCaption id={id} label={label} />
      <MultipleChoice
        id={id}
        labelId={id + "-label"}
        aria={{ "aria-describedby": helperText ? id + "-help" : undefined }}
        disabled={disabled}
        options={options.map((key) => ({
          id: key,
          label: getOptionLabel(key),
        }))}
        selected={value}
        onChange={(ids) => onChange(null, ids)}
        searchable
        title={value.length ? value.map(getOptionLabel).join("、") : "选择范围"}
      />
      {helperText && (
        <span className="field-help" id={id + "-help"}>
          {helperText}
        </span>
      )}
    </div>
  );
}
