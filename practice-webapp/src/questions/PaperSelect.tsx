import { useId } from "react";
import { BookOpen, CircleCheck, CircleDashed } from "lucide-react";
import type {
  QuestionPaperProgress,
  QuestionScopeStats,
} from "../../shared/types";
import { Label } from "../components/ui/label";
import { useMediaQuery } from "../components/controls/actions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";

type Progress = Pick<QuestionScopeStats, "attempted" | "total" | "recited">;
type PaperChoice = {
  id: string;
  title: string;
  bank?: string;
  progress?: Progress;
};

function ProgressMetric({
  label,
  value,
  total,
  compact,
}: {
  label?: "背诵" | "做题";
  value: number;
  total: number;
  compact: boolean;
}) {
  return (
    <span className="paper-progress-metric" data-reading={label === "背诵"}>
      <span className="sr-only">
        {label ?? "已作答"} {value} 题，共 {total} 题
      </span>
      <span className="paper-progress-numbers" aria-hidden="true">
        {label && <span className="paper-metric-label">{label}</span>}
        <span className="paper-progress-ratio">
          <b>{value}</b>
          <span>/</span>
          <span>{total}</span>
        </span>
      </span>
      {!compact && (
        <span className="paper-progress-track" aria-hidden="true">
          <i style={{ width: `${total ? (100 * value) / total : 0}%` }} />
        </span>
      )}
    </span>
  );
}

function PaperChoiceLabel({
  choice,
  compact = false,
}: {
  choice: PaperChoice;
  compact?: boolean;
}) {
  const { title, bank, progress } = choice;
  if (!progress) return <span className="truncate">{title}</span>;

  const { attempted, recited, total } = progress;
  const complete = total > 0 && attempted === total;
  const readComplete = total > 0 && recited === total;
  const Icon = complete ? CircleCheck : readComplete ? BookOpen : CircleDashed;
  const status = complete
    ? recited === undefined
      ? "已完成"
      : "已做完"
    : readComplete
      ? "已完成背诵"
      : "未完成";
  const fullTitle = bank ? `${bank} · ${title}` : title;
  return (
    <span
      className="paper-progress-choice"
      data-status={
        complete ? "complete" : readComplete ? "recited" : "incomplete"
      }
      data-recitation={recited !== undefined}
      data-compact={compact}
    >
      <span className="paper-progress-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="paper-progress-info">
        <span className="paper-progress-title" title={fullTitle}>
          {compact ? fullTitle : title}
        </span>
        <span
          className={
            compact && recited === undefined
              ? "sr-only"
              : "paper-progress-subtitle"
          }
        >
          {bank && !compact && (
            <span className="paper-progress-bank">{bank} · </span>
          )}
          <span className="paper-progress-state">{status}</span>
        </span>
      </span>
      <span className="paper-progress-count">
        {recited !== undefined && (
          <ProgressMetric
            label="背诵"
            value={recited}
            total={total}
            compact={compact}
          />
        )}
        <ProgressMetric
          label={recited === undefined ? undefined : "做题"}
          value={attempted}
          total={total}
          compact={compact}
        />
      </span>
    </span>
  );
}

export function PaperSelect({
  papers,
  value,
  bank,
  subject,
  overall,
  loading,
  onChange,
}: {
  papers: QuestionPaperProgress[];
  value: string;
  bank: string;
  subject: string;
  overall?: Progress;
  loading: boolean;
  onChange: (id: string) => void;
}) {
  const id = useId();
  // Radix scrolls the focused option into view when an edge button mounts.
  // Let the viewport handle touch scrolling without pulling it back to that option.
  const touchScrolling = useMediaQuery("(any-pointer: coarse)");
  const choices: PaperChoice[] = [
    {
      id: "",
      title: papers.length
        ? "全部套卷"
        : loading
          ? "加载套卷…"
          : "未按套卷编排",
      progress: papers.length ? overall : undefined,
    },
    ...papers.map((paper) => ({
      id: paper.id,
      title:
        subject || !paper.subjectId
          ? paper.name
          : `${paper.subject} · ${paper.name}`,
      bank: bank ? undefined : paper.bank,
      progress: {
        attempted: paper.attempted,
        total: paper.count,
        recited: paper.recited,
      },
    })),
  ];
  let current = choices.find((choice) => choice.id === value);
  if (!current) {
    current = {
      id: value,
      title: loading ? "正在读取套卷…" : "套卷已不可用，请重新选择",
    };
    choices.push(current);
  }
  return (
    <div className="field paper-progress-field">
      <Label id={id} htmlFor={id + "-select"} className="field-label">
        套卷
      </Label>
      <Select
        value={":" + value}
        onValueChange={(key) => onChange(key.slice(1))}
        disabled={!value && !papers.length}
      >
        <SelectTrigger
          id={id + "-select"}
          aria-labelledby={id}
          aria-describedby={id + "-value"}
          className="paper-progress-trigger w-full min-w-0"
        >
          <SelectValue id={id + "-value"}>
            <PaperChoiceLabel choice={current} compact />
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          showScrollButtons={!touchScrolling}
          className="paper-progress-menu"
        >
          {choices.map((choice) => (
            <SelectItem
              key={choice.id}
              value={":" + choice.id}
              textValue={[choice.bank, choice.title]
                .filter(Boolean)
                .join(" · ")}
            >
              <PaperChoiceLabel choice={choice} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
