import { Fragment, useId, type ReactNode } from "react";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";

export function ScopeSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: {
    id: string;
    name: string;
    count?: number | string;
    icon?: ReactNode;
    separatorBefore?: boolean;
  }[];
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const selected = options.find((option) => option.id === value);
  // The all-items filter has an empty id, which Radix reserves for its placeholder.
  return (
    <div className="field scope-select">
      <Label id={id} htmlFor={id + "-select"} className="field-label">
        {label}
      </Label>
      <Select
        disabled={disabled}
        value={":" + value}
        onValueChange={(key) => onChange(key.slice(1))}
      >
        <SelectTrigger
          id={id + "-select"}
          aria-labelledby={id}
          className="w-full min-w-0"
        >
          <SelectValue>
            {selected?.icon}
            <span className="truncate" title={selected?.name}>
              {selected?.name}
            </span>
            {selected?.count !== undefined && (
              <span className="scope-trigger-count shrink-0 text-muted-foreground tabular-nums">
                {selected.count} 道
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="scope-menu">
          {options.map((option) => (
            <Fragment key={option.id}>
              {option.separatorBefore && <SelectSeparator />}
              <SelectItem value={":" + option.id} textValue={option.name}>
                <span className="scope-option-name">
                  {option.icon}
                  {option.name}
                </span>
                {option.count !== undefined && (
                  <span className="scope-option-count">
                    <span className="sr-only"> · </span>
                    {option.count} 道
                  </span>
                )}
              </SelectItem>
            </Fragment>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
