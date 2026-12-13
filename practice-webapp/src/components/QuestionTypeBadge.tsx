import {
  ChartColumn,
  CircleDot,
  ListChecks,
  ListOrdered,
  PenLine,
  Scale,
} from "lucide-react";
import { Badge } from "./ui/badge";
import { examTypeLabels } from "../../shared/simulation";
import { typeLabels } from "./Common";
import "./QuestionTypeBadge.css";

const labels = { ...typeLabels, ordered: examTypeLabels.ordered, "data-analysis": "资料分析" };
const icons = {
  single: CircleDot,
  multiple: ListChecks,
  "true-false": Scale,
  short: PenLine,
  ordered: ListOrdered,
  "data-analysis": ChartColumn,
};

export function QuestionTypeBadge({
  type,
  compact = false,
}: {
  type: keyof typeof labels;
  compact?: boolean;
}) {
  const Icon = icons[type] ?? CircleDot;
  return (
    <Badge
      variant="secondary"
      className="question-type-badge"
      data-type={type}
      data-size={compact ? "compact" : "default"}
    >
      <Icon aria-hidden="true" strokeWidth={2.25} />
      {labels[type] ?? type}
    </Badge>
  );
}
