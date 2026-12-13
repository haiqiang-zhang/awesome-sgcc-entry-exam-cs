import { IconButton, Tooltip } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { MobileMenuSlot } from "./MobileNavigation";
import { createPortal } from "react-dom";

interface PracticeDockProps {
  single?: boolean;
  browsing?: {
    previous: boolean;
    next: boolean;
    loading: boolean;
    position: number | null;
    total: number;
  };
  navigating?: boolean;
  recitation?: boolean;
  embedded?: boolean;
  container?: HTMLElement | null;
  answerCard?: ReactNode;
  disabled?: boolean;
  index: number;
  total: number;
  busy: boolean;
  answered: boolean;
  selected: number;
  outcome?: "pending" | "wrong" | "corrected" | "correct";
  canGrade: boolean;
  correction: boolean;
  random: boolean;
  endActionLabel?: string;
  offline: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onSubmit: () => void;
  onRetry: () => void;
  onExplanation: () => void;
}

/** Kept outside the scrollable question so long scans never bury navigation. */
export function PracticeDock(props: PracticeDockProps) {
  const {
    single = false,
    browsing,
    navigating = false,
    recitation = false,
    embedded,
    container,
    answerCard,
    disabled = false,
    index,
    total,
    busy,
    answered,
    selected,
    outcome,
    canGrade,
    correction,
    random,
    endActionLabel,
    offline,
    onPrevious,
    onNext,
    onSubmit,
    onRetry,
    onExplanation,
  } = props;
  const menuSlot = useContext(MobileMenuSlot);
  const last = index >= total - 1;
  const locked = busy || disabled;
  const isolated = single && !browsing;
  const visibleOutcome = !recitation && !offline && answered ? outcome : undefined;
  const message = recitation
    ? "首次背诵 · 仅记阅读进度"
    : offline
      ? "离线浏览 · 联网后可提交"
      : visibleOutcome
        ? {
            pending: "已记录 · 答案待核对",
            wrong: "已收进错题本",
            corrected: "订正完成",
            correct: "回答正确",
          }[visibleOutcome]
        : selected
          ? `已选择 ${selected} 项`
          : "选择答案后提交";
  const dock = (
    <section className="practice-dock" aria-label="刷题操作栏">
      <div className="practice-dock-inner">
        <div className="dock-status">
          <span
            role="status"
            className={
              visibleOutcome ? `feedback-${visibleOutcome}`
                : !recitation && !offline && selected ? "selection-progress"
                : undefined
            }
          >
            {message}
          </span>
          <div className="dock-status-actions">
            {answered && !recitation ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={locked}
                onClick={onExplanation}
              >
                查看解析
              </Button>
            ) : browsing ? (
              <span className="dock-counter" aria-label="筛选结果位置">
                {browsing.loading
                  ? ""
                  : browsing.position !== null
                    ? `${browsing.position} / ${browsing.total}`
                    : `当前筛选 ${browsing.total} 题`}
              </span>
            ) : !single ? (
              <span className="dock-counter">
                {index + 1} / {total}
              </span>
            ) : null}
            {answerCard}
            {!embedded && menuSlot && <span ref={menuSlot} className="dock-menu-slot" />}
          </div>
        </div>
        <div
          className={`dock-buttons${isolated ? " dock-buttons-single" : ""}`}
        >
          {!embedded && !isolated && (
            <Tooltip title="上一题">
              <span>
                <IconButton
                  aria-label="上一题"
                  disabled={
                    locked ||
                    (browsing
                      ? browsing.loading || !browsing.previous
                      : index === 0)
                  }
                  onClick={onPrevious}
                >
                  <ChevronLeft size={22} />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {recitation ? (
            <Button variant="outline" onClick={onExplanation}>
              查看解析
            </Button>
          ) : answered ? (
            <Button variant="outline" disabled={locked} onClick={onRetry}>
              <RotateCcw size={16} />
              再练一次
            </Button>
          ) : (
            <Button
              variant="default"
              onClick={onSubmit}
              disabled={!selected || locked || offline}
            >
              {busy && !navigating
                ? "正在记录…"
                : !canGrade
                  ? "记录答案（待核对）"
                  : correction
                    ? "提交订正"
                    : "提交答案"}

              <ArrowRight size={17} />
            </Button>
          )}
          {!isolated && (
            <Button
              variant={answered ? "default" : "outline"}
              disabled={
                locked ||
                (recitation && offline) ||
                (browsing
                  ? browsing.loading || !browsing.next
                  : last && !random && !endActionLabel)
              }
              onClick={onNext}
            >
              {browsing
                ? browsing.loading || browsing.next
                  ? "下一题"
                  : "已到最后一题"
                : !last
                  ? recitation
                    ? "已读，下一题"
                    : "下一题"
                  : endActionLabel || (random ? "重新随机" : "已到最后一题")}

              <ChevronRight size={17} />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
  return container ? createPortal(dock, container) : dock;
}
