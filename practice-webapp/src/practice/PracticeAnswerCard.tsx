import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, CircleDot, Grid2X2, Minus, X } from "lucide-react";
import { AnswerCardStar } from "@/components/AnswerCardStar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/components/controls";
import type { PracticeRoundProgress } from "../../shared/practice-round";
import "./PracticeAnswerCard.css";

type Props = {
  round: PracticeRoundProgress;
  onJump: (index: number) => boolean | Promise<boolean>;
  disabled?: boolean;
  mobile?: boolean;
  progress: RecitationProgress;
};
type RecitationProgress = {
  read: ReadonlySet<number>;
  states: ReadonlyMap<number, "seen" | "done">;
  practiced: number;
};

const gridGap = 5;
const states = {
  correct: "答对",
  wrong: "答错",
  ungraded: "待判分",
  unanswered: "未答",
  answered: "已答",
  seen: "已背诵",
  done: "已做完",
  unread: "未完成",
} as const;
type ItemState = keyof typeof states;

function StateMark({ state, secondary = false }: { state: ItemState; secondary?: boolean }) {
  const Icon = {
    correct: Check,
    wrong: X,
    ungraded: Minus,
    seen: BookOpen,
    done: Check,
    answered: CircleDot,
    unanswered: null,
    unread: null,
  }[state];
  return (
    Icon && (
      <Icon
        className={secondary ? "answer-reading-mark" : "answer-outcome-mark"}
        aria-hidden
        size={10}
        strokeWidth={2.8}
      />
    )
  );
}

/** Keep the native scrollbar at the full round height even for whole-bank rounds. */
function QuestionNumbers({
  round,
  mobile,
  itemStates,
  read,
  locked,
  onChoose,
}: {
  round: PracticeRoundProgress;
  mobile?: boolean;
  itemStates: ReadonlyMap<number, ItemState>;
  read: ReadonlySet<number>;
  locked: boolean;
  onChoose: (index: number) => void;
}) {
  const scrollBox = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [topRow, setTopRow] = useState(0);
  const previous = useRef<{
    round: string;
    index: number;
    columns: number;
    height: number;
  } | null>(null);
  const favorites = useMemo(
    () => new Set(round.favoriteIndices),
    [round.favoriteIndices],
  );
  const rowHeight = mobile ? 44 : 40;
  const pitch = rowHeight + gridGap;
  const minWidth = round.total >= 1000 ? 46 : mobile ? 44 : 34;
  const columns = Math.max(
    1,
    Math.floor((size.width + gridGap) / (minWidth + gridGap)),
  );
  const rows = Math.ceil(round.total / columns);
  const virtual = round.total > 500;
  const buffer = Math.ceil(100 / columns);
  const visibleRows = Math.ceil(size.height / pitch) + 1;
  const firstRow = virtual
    ? Math.min(Math.max(0, rows - 1), Math.max(0, topRow - buffer))
    : 0;
  const endRow = virtual ? Math.min(rows, topRow + visibleRows + buffer) : rows;
  const first = firstRow * columns;
  const end = Math.min(round.total, endRow * columns);

  useLayoutEffect(() => {
    const node = scrollBox.current!;
    const measure = () => {
      const width = node.clientWidth;
      const height = node.clientHeight;
      setSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = scrollBox.current!;
    if (!size.width || !size.height) return;
    const last = previous.current;
    const changedQuestion =
      !last || last.round !== round.id || last.index !== round.currentIndex;
    const top = node.scrollTop;
    const currentTop = Math.floor(round.currentIndex / columns) * pitch;

    if (changedQuestion) {
      if (currentTop < top || currentTop + rowHeight > top + size.height) {
        node.scrollTop = currentTop - (size.height - rowHeight) / 2;
      }
    } else if (last.columns !== columns) {
      // Keep the question being browsed in view after a mobile rotation.
      const oldTop = Math.floor(last.index / last.columns) * pitch;
      const wasShowingCurrent = oldTop >= top && oldTop < top + last.height;
      const anchor = wasShowingCurrent
        ? last.index
        : Math.floor(top / pitch) * last.columns;
      node.scrollTop = Math.floor(anchor / columns) * pitch;
    }
    previous.current = {
      round: round.id,
      index: round.currentIndex,
      columns,
      height: size.height,
    };
    if (virtual) setTopRow(Math.floor(node.scrollTop / pitch));
  }, [round.id, round.currentIndex, columns, pitch, rowHeight, size, virtual]);

  return (
    <div
      className="practice-answer-numbers"
      role="group"
      aria-label="本轮题号"
      ref={scrollBox}
      tabIndex={0}
      onScroll={
        virtual
          ? (event) =>
              setTopRow(Math.floor(event.currentTarget.scrollTop / pitch))
          : undefined
      }
    >
      <div
        className="practice-answer-grid"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridAutoRows: rowHeight,
          gap: gridGap,
          paddingBlockStart: firstRow * pitch,
          paddingBlockEnd: (rows - endRow) * pitch,
        }}
      >
        {Array.from({ length: end - first }, (_, offset) => {
          const i = first + offset;
          const state =
            itemStates.get(i) ??
            (round.activity === "recitation" ? "unread" : "unanswered");
          const current = i === round.currentIndex;
          const favorite = favorites.has(i);
          const separateRead = state === "done" && read.has(i);
          const label = `第 ${i + 1} 题，${states[state]}${separateRead ? "，" + states.seen : ""}${current ? "，当前题" : ""}${favorite ? "，已收藏" : ""}`;
          return (
            <button
              key={i}
              type="button"
              aria-label={label}
              title={label}
              data-outcome={state}
              aria-current={current ? "step" : undefined}
              disabled={locked && !current}
              onClick={() => onChoose(i)}
            >
              {i + 1}
              {favorite && <AnswerCardStar />}
              <StateMark state={state} />
              {separateRead && <StateMark state="seen" secondary />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AnswerGrid({
  round,
  disabled,
  onJump,
  onChosen,
  mobile,
  progress,
}: Props & { onChosen?: () => void }) {
  const [target, setTarget] = useState("");
  const [jumpError, setJumpError] = useState("");
  const [jumping, setJumping] = useState(false);
  const pendingJump = useRef(false);
  useEffect(() => {
    setTarget("");
    setJumpError("");
  }, [round.id, round.currentIndex]);

  const reciting = round.activity === "recitation";
  const outcomes = round.answerOutcomes;
  const itemStates = useMemo(() => {
    if (reciting) return progress.states;
    const entries = new Map<number, ItemState>();
    if (outcomes) {
      for (const state of ["correct", "wrong", "ungraded"] as const) {
        for (const i of outcomes[state]) entries.set(i, state);
      }
    } else {
      for (const i of round.answeredIndices) entries.set(i, "answered");
    }
    return entries;
  }, [progress, reciting, outcomes, round.answeredIndices]);
  const legend: ItemState[] = reciting
    ? ["unread", "seen", "done"]
    : outcomes
      ? ["unanswered", "correct", "wrong", "ungraded"]
      : ["unanswered", "answered"];

  const locked = disabled || jumping;

  async function go(index: number) {
    if (index === round.currentIndex) {
      onChosen?.();
      return;
    }
    if (locked || pendingJump.current) return;
    pendingJump.current = true;
    setJumping(true);
    setJumpError("");
    try {
      if (await onJump(index)) onChosen?.();
      else setJumpError("未能跳转，请重试。");
    } catch {
      setJumpError("未能跳转，请重试。");
    } finally {
      pendingJump.current = false;
      setJumping(false);
    }
  }

  return (
    <div className="practice-answer-body">
      {reciting && (
        <div className="practice-answer-totals" aria-label="全局背诵和做题进度">
          <span>背诵 <b>{progress.read.size}</b> / {round.total}</span>
          <span>做题 <b>{progress.practiced}</b> / {round.total}</span>
        </div>
      )}
      <div className="practice-answer-key" aria-label="题号状态">
        <span>
          <i className="practice-answer-current-key" />
          当前
        </span>
        {legend.map((state) => (
          <span key={state}>
            <i data-outcome={state}>
              <StateMark state={state} />
            </i>
            {states[state]}
          </span>
        ))}
        <span>
          <AnswerCardStar />
          已收藏
        </span>
      </div>
      <QuestionNumbers
        round={round}
        mobile={mobile}
        itemStates={itemStates}
        read={progress.read}
        locked={!!locked}
        onChoose={go}
      />
      {round.total > 300 && (
        <form
          className="practice-answer-jump"
          onSubmit={(event) => {
            event.preventDefault();
            const index = Number(target) - 1;
            if (
              target &&
              Number.isSafeInteger(index) &&
              index >= 0 &&
              index < round.total
            )
              void go(index);
          }}
        >
          <input
            type="number"
            inputMode="numeric"
            aria-label="跳转题号"
            placeholder="输入题号"
            min={1}
            max={round.total}
            step={1}
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={locked || !target}
          >
            跳转
          </Button>
        </form>
      )}
      {jumpError && (
        <p className="practice-answer-error" role="alert">
          {jumpError}
        </p>
      )}
    </div>
  );
}

function MobileCard(props: Props & { countLabel: string }) {
  const [open, setOpen] = useState(false);
  const title = props.round.activity === "recitation" ? "背诵进度" : "答题卡";
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="practice-answer-trigger"
        >
          <Grid2X2 aria-hidden size={15} />
          {title}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="practice-answer-sheet"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <div className="practice-answer-head">
          <SheetTitle>{title}</SheetTitle>
          <small>{props.countLabel}</small>
          <SheetClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`关闭${title}`}>
              <X aria-hidden size={18} />
            </Button>
          </SheetClose>
        </div>
        <AnswerGrid {...props} onChosen={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

export function useRecitationProgress(round: PracticeRoundProgress | null | undefined, currentDisclosed: boolean): RecitationProgress {
  const { activity, disclosedIndices, practicedIndices, reviewedIndices, answeredIndices, currentIndex } = round ?? {};
  return useMemo(() => {
    const read = new Set<number>();
    const states = new Map<number, "seen" | "done">();
    const practiced = activity === "recitation" ? practicedIndices ?? answeredIndices ?? [] : [];
    if (activity === "recitation") {
      for (const i of disclosedIndices ?? reviewedIndices ?? []) read.add(i);
      // The current answer can become visible just after the server returned the round.
      if (currentDisclosed && currentIndex !== undefined) read.add(currentIndex);
      for (const i of read) states.set(i, "seen");
      for (const i of practiced) states.set(i, "done");
    }
    return { read, states, practiced: practiced.length };
  }, [activity, disclosedIndices, practicedIndices, reviewedIndices, answeredIndices, currentIndex, currentDisclosed]);
}

export function PracticeAnswerCard(props: Props) {
  const narrow = useMediaQuery("(max-width: 1000px)");
  const { round, progress } = props;
  if (!round.total || narrow !== !!props.mobile) return null;
  const countLabel = round.activity === "recitation"
    ? `全局已学 ${progress.states.size} / ${round.total} 题`
    : `共 ${round.total} 题`;
  if (props.mobile) return <MobileCard key={round.id} {...props} countLabel={countLabel} />;
  const title = props.round.activity === "recitation" ? "背诵进度" : "答题卡";
  return (
    <Card className="practice-answer-card" role="region" aria-label={title}>
      <div className="practice-answer-head">
        <h2>{title}</h2>
        <small>{countLabel}</small>
      </div>
      <AnswerGrid {...props} />
    </Card>
  );
}
