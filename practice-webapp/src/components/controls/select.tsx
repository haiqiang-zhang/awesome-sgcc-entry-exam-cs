import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useId,
  useRef,
  useState,
  type AriaAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { Check, ChevronDown } from "lucide-react";
import * as SelectUI from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Checkbox as MarkedCheckbox } from "./toggles";

export const FormContext = createContext(false);
export function FormControl({
  disabled,
  className,
  children,
}: {
  size?: "small" | "medium";
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <FormContext.Provider value={!!disabled}>
      <div className={cn("field", className)}>{children}</div>
    </FormContext.Provider>
  );
}

export function InputLabel({
  id,
  children,
}: {
  id?: string;
  shrink?: boolean;
  children: ReactNode;
}) {
  return (
    <Label id={id} className="field-label">
      {children}
    </Label>
  );
}

export function ListItemText({
  primary,
}: {
  primary: ReactNode;
  sx?: { ml?: number };
}) {
  return <span>{primary}</span>;
}

interface OptionProps {
  value: string | number;
  children: ReactNode;
  disabled?: boolean;
  sx?: object;
}
export function MenuItem({ children }: OptionProps) {
  return <>{children}</>;
}

type Value = string | string[];
export type ValueChange<T> = { target: { value: T } };
interface SelectProps<T extends Value> {
  id?: string;
  label?: ReactNode;
  labelId?: string;
  multiple?: boolean;
  displayEmpty?: boolean;
  value?: T;
  defaultValue?: T;
  onChange?: (event: ValueChange<T>) => void;
  renderValue?: (value: T) => ReactNode;
  disabled?: boolean;
  required?: boolean;
  inputProps?: AriaAttributes;
  name?: string;
  children?: ReactNode;
  MenuProps?: { slotProps?: { paper?: { sx?: { maxHeight?: number } } } };
}

type Option = { id: string; label: ReactNode; disabled?: boolean };

export function MultipleChoice({
  id,
  labelId,
  aria,
  options,
  selected,
  onChange,
  disabled,
  title,
  searchable,
  maxHeight,
}: {
  id?: string;
  labelId?: string;
  aria?: AriaAttributes;
  options: Option[];
  selected: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  title: ReactNode;
  searchable?: boolean;
  maxHeight?: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const visible =
    searchable && query.trim()
      ? options.filter((o) =>
          String(o.label)
            .toLocaleLowerCase()
            .includes(query.trim().toLocaleLowerCase()),
        )
      : options;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          id={id}
          role="combobox"
          aria-haspopup="listbox"
          aria-controls={listId}
          aria-expanded={open}
          aria-labelledby={labelId}
          {...aria}
          disabled={disabled}
          className="field-select-trigger"
        >
          <span>{title}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="field-select-popover p-1"
        style={{ maxHeight }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (
            searchInput.current ??
            list.current?.querySelector<HTMLElement>(
              '[aria-selected="true"]:not(:disabled), button:not(:disabled)',
            )
          )?.focus();
        }}
        onKeyDown={(event) => {
          const buttons = Array.from(
            list.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? [],
          );
          if (!buttons.length) return;
          const index = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const key = event.key;
          if (
            key !== "ArrowDown" &&
            key !== "ArrowUp" &&
            (index < 0 || (key !== "Home" && key !== "End"))
          )
            return;
          event.preventDefault();
          const next =
            key === "Home"
              ? 0
              : key === "End"
                ? buttons.length - 1
                : key === "ArrowDown"
                  ? (index + 1) % buttons.length
                  : index < 1
                    ? buttons.length - 1
                    : index - 1;
          buttons[next].focus();
        }}
      >
        {searchable && (
          <Input
            ref={searchInput}
            value={query}
            aria-label="搜索选项"
            placeholder="搜索选项"
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
        <div
          ref={list}
          role="listbox"
          id={listId}
          aria-labelledby={labelId}
          aria-label={aria?.["aria-label"]}
          aria-multiselectable="true"
        >
          {visible.map((option) => {
            const checked = selected.includes(option.id);
            return (
              <button
                type="button"
                key={option.id}
                role="option"
                aria-selected={checked}
                disabled={option.disabled}
                className="field-multiple-option"
                onClick={() =>
                  onChange(
                    checked
                      ? selected.filter((v) => v !== option.id)
                      : [...selected, option.id],
                  )
                }
              >
                <span className="field-option-check" aria-hidden="true">
                  {checked && <Check size={14} />}
                </span>
                {option.label}
              </button>
            );
          })}
          {!visible.length && <p className="field-help">没有匹配的选项</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Select<T extends Value = string>({
  value: controlled,
  defaultValue,
  onChange,
  children,
  multiple,
  disabled,
  id,
  labelId,
  label,
  inputProps,
  renderValue,
  MenuProps,
  name,
  required,
}: SelectProps<T>) {
  const [local, setLocal] = useState<T>(
    () => defaultValue ?? ((multiple ? [] : "") as T),
  );
  const value = controlled ?? local;
  const inheritedDisabled = useContext(FormContext);
  const options = Children.toArray(children).filter(
    (child): child is ReactElement<OptionProps> =>
      isValidElement<OptionProps>(child),
  );
  const change = (next: T) => {
    if (controlled === undefined) setLocal(next);
    onChange?.({ target: { value: next } });
  };
  if (multiple)
    return (
      <MultipleChoice
        id={id}
        labelId={labelId}
        aria={inputProps}
        disabled={disabled || inheritedDisabled}
        options={options.map(({ props }) => ({
          id: String(props.value),
          disabled: props.disabled,
          label: Children.toArray(props.children).filter(
            (n) => !(isValidElement(n) && n.type === MarkedCheckbox),
          ),
        }))}
        selected={Array.isArray(value) ? value : []}
        onChange={(next) => change(next as T)}
        title={
          renderValue
            ? renderValue(value)
            : Array.isArray(value)
              ? value.join("、")
              : value
        }
        maxHeight={MenuProps?.slotProps?.paper?.sx?.maxHeight}
      />
    );
  const current = options.find(
    (option) => String(option.props.value) === value,
  );
  return (
    <SelectUI.Select
      value={"v:" + value}
      onValueChange={(v) => change(v.slice(2) as T)}
      disabled={disabled || inheritedDisabled}
      required={required}
      name={name}
    >
      <SelectUI.SelectTrigger
        id={id}
        className="field-select-trigger"
        aria-labelledby={labelId}
        aria-label={!labelId && typeof label === "string" ? label : undefined}
        {...inputProps}
      >
        <SelectUI.SelectValue>
          {renderValue ? renderValue(value) : current?.props.children}
        </SelectUI.SelectValue>
      </SelectUI.SelectTrigger>
      <SelectUI.SelectContent position="popper">
        {options.map(({ props }) => (
          <SelectUI.SelectItem
            key={props.value}
            value={"v:" + props.value}
            disabled={props.disabled}
          >
            {props.children}
          </SelectUI.SelectItem>
        ))}
      </SelectUI.SelectContent>
    </SelectUI.Select>
  );
}
