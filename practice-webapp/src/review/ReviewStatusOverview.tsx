import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
  CardAction,
} from "@/components/ui/card";
import type { ReactNode } from "react";
import { ErrorState } from "../components/Common";
import "../collections/collections.css";
export interface ReviewStatusItem {
  id: string;
  label: string;
  count: number;
  color?: string;
}
/** Shared layout for scope-aware review counts and status filters. */
export function ReviewStatusOverview({
  title,
  label,
  description,
  icon,
  action,
  items,
  total,
  selected,
  loading,
  error,
  retry,
  onSelect,
  note,
  className = "",
}: {
  title: string;
  label: string;
  description: string;
  icon: ReactNode;
  action?: ReactNode;
  items: ReviewStatusItem[];
  total: number;
  selected: string;
  loading: boolean;
  error: string;
  retry: () => void;
  onSelect: (id: string) => void;
  note: string;
  className?: string;
}) {
  return (
    <Card
      role="region"
      className={`collection-overview ${className}`}
      aria-label={label}
      aria-busy={loading}
    >
      <CardHeader className="collection-overview-title">
        <CardTitle>
          <h2 className="flex items-center gap-2">
            {icon}
            {title}
          </h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent>
        <div
          className="collection-statuses"
          role="group"
          aria-label="复习状态筛选"
        >
          {items.map((s) => (
            <Button
              variant={selected === s.id ? "secondary" : "ghost"}
              className="h-auto min-w-0 flex-wrap justify-between"
              key={s.id}
              aria-pressed={selected === s.id}
              onClick={() => onSelect(s.id)}
            >
              <span>
                {s.color && <i style={{ background: s.color }} />}
                {s.label}
              </span>
              <strong>{loading || error ? "—" : s.count}</strong>
            </Button>
          ))}
        </div>
        <div className="collection-distribution" aria-hidden="true">
          {items
            .filter((s) => s.color)
            .map((s) => (
              <span
                key={s.id}
                style={{
                  backgroundColor: s.color,
                  width: `${!loading && !error && total ? (s.count / total) * 100 : 0}%`,
                }}
              />
            ))}
        </div>
        <p className="collection-summary-note">{note}</p>
        {error && <ErrorState message={error} retry={retry} />}
      </CardContent>
    </Card>
  );
}
