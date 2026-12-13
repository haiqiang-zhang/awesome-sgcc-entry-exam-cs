import { Badge } from "./ui/badge";
import { Check, CheckCheck, Clock3, X } from "lucide-react";
import {
  learningOutcomeLabels,
  type LearningOutcome,
} from "../../shared/learning-status";

const appearances = {
  unattempted: {
    description: "还没有提交过答案。",
    icon: null,
  },
  correct: {
    description: "已有正确作答，且从未答错。",
    icon: Check,
  },
  wrong: {
    description: "尚未订正，或订正后再次答错。",
    icon: X,
  },
  corrected: {
    description: "曾经答错，最近一次可判分的作答已答对。",
    icon: CheckCheck,
  },
  ungraded: {
    description: "已有作答记录，尚无可判分的作答。",
    icon: Clock3,
  },
};

/** One status chip shared by question lists, practice and imported exam errors. */
export function LearningStatusChip({ status }: { status: LearningOutcome }) {
  const appearance = appearances[status];
  const Icon = appearance.icon;
  return (
    <Badge
      className="learning-status-chip outcome-badge"
      variant="outline"
      data-learning-status={status}
      title={appearance.description}
    >
      {Icon && <Icon aria-hidden />}
      {learningOutcomeLabels[status]}
    </Badge>
  );
}
