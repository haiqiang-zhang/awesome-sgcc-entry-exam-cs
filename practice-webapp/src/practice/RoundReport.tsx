import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { CheckCheck } from "lucide-react";
import type { RoundResultGroup } from "../../shared/practice-round";
import { questionScoreWeight } from "../../shared/practice";
import { typeLabels } from "../components/Common";
import { QuestionTypeBadge } from "../components/QuestionTypeBadge";
import { navigate } from "../api";
import "./round-report.css";

const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 1,
});
function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return seconds + " 秒";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " 分 " + (seconds % 60) + " 秒";
  return Math.floor(minutes / 60) + " 小时 " + (minutes % 60) + " 分";
}

function Confetti() {
  return (
    <div className="round-confetti" aria-hidden="true">
      {Array.from({ length: 46 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: ((i * 37) % 101) + "%",
              "--drift": ((i * 43) % 141) - 70 + "px",
              "--spin": (i % 2 ? -1 : 1) * (180 + i * 27) + "deg",
              animationDelay: (i % 9) * 50 + "ms",
              backgroundColor: `var(--chart-${(i % 6) + 1})`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function RoundReport({
  groups,
  reciting,
  celebrate,
}: {
  groups: RoundResultGroup[];
  reciting: boolean;
  celebrate: boolean;
}) {
  const [by, setBy] = useState<"type" | "subject">("type");
  const breakdown = new Map<
    string,
    Pick<RoundResultGroup, "correct" | "wrong" | "ungraded" | "read"> & {
      type?: RoundResultGroup["type"];
    }
  >();
  let correct = 0,
    wrong = 0,
    ungraded = 0,
    read = 0,
    durationMs = 0,
    earnedPoints = 0,
    possiblePoints = 0;
  for (const group of groups) {
    const w = questionScoreWeight(group.type);
    correct += group.correct;
    wrong += group.wrong;
    earnedPoints += group.correct * w;
    possiblePoints += (group.correct + group.wrong) * w;
    ungraded += group.ungraded;
    read += group.read;
    durationMs += group.durationMs;
    const label = by === "type" ? typeLabels[group.type] : group.subject;
    const row = breakdown.get(label) ?? {
      type: by === "type" ? group.type : undefined,
      correct: 0,
      wrong: 0,
      ungraded: 0,
      read: 0,
    };
    row.correct += group.correct;
    row.wrong += group.wrong;
    row.ungraded += group.ungraded;
    row.read += group.read;
    breakdown.set(label, row);
  }
  const graded = correct + wrong,
    answered = graded + ungraded;
  const results = reciting
    ? [["read", "已读", read] as const]
    : ([
        ["correct", "答对", correct],
        ["wrong", "答错", wrong],
        ["ungraded", "待判分", ungraded],
      ] as const);
  const correctStop = (100 * correct) / (answered || 1),
    gradedStop = (100 * graded) / (answered || 1);
  const sorted = [...breakdown].sort(([, a], [, b]) =>
    reciting
      ? b.read - a.read
      : b.wrong - a.wrong || b.correct + b.ungraded - (a.correct + a.ungraded),
  );
  const mostWrong = sorted[0]?.[1].wrong ?? 0;
  const leaders = sorted.filter(([, group]) => group.wrong === mostWrong);
  return (
    <section
      id="round-report"
      className="round-report"
      aria-label={reciting ? "本轮背诵报告" : "本轮练习报告"}
      tabIndex={-1}
    >
      {celebrate && <Confetti />}
      <header className="round-report-heading">
        <div>
          <span>
            <CheckCheck size={16} aria-hidden="true" />
            本轮已完成
          </span>
          <h2>{reciting ? "背诵报告" : "练习报告"}</h2>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigate("overview")}
        >
          返回总览
        </Button>
      </header>
      <div className="round-report-grid">
        <div className="round-report-outcomes">
          <div
            className="round-report-ring"
            role="img"
            aria-label={results
              .map(([, label, n]) => label + " " + n + " 道")
              .join("，")}
            style={{
              background: reciting
                ? "var(--progress)"
                : `conic-gradient(var(--correct) 0% ${correctStop}%,var(--danger) ${correctStop}% ${gradedStop}%,var(--warning) ${gradedStop}% 100%)`,
            }}
          >
            <div aria-hidden="true">
              <strong>{reciting ? read : answered}</strong>
              <small>{reciting ? "道已读" : "道已答"}</small>
            </div>
          </div>
          <div>
            {reciting ? (
              <>
                <span className="round-report-muted">本轮涵盖</span>
                <strong className="round-report-value">
                  {new Set(groups.map((g) => g.subject)).size} 科
                </strong>
              </>
            ) : (
              <>
                <span className="round-report-muted">已判分正确率</span>
                <strong className="round-report-value">
                  {possiblePoints ? percent.format(earnedPoints / possiblePoints) : "—"}
                </strong>
              </>
            )}
            {reciting && graded > 0 && (
              <div>本轮自测正确率 {percent.format(earnedPoints / possiblePoints)}（答对 {correct} / 已判分 {graded} 题）</div>
            )}
            <div className="round-report-legend">
              {results.map(([key, label, n]) => (
                <span key={key}>
                  <i className={"rr-" + key} />
                  {label} <b>{n}</b>
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="round-report-breakdown">
          <div className="round-report-chart-heading">
            <h3>{reciting ? "阅读分布" : "答题表现"}</h3>
            <div role="group" aria-label="统计维度">
              {(["type", "subject"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={by === key}
                  onClick={() => setBy(key)}
                >
                  {key === "type" ? "按题型" : "按科目"}
                </button>
              ))}
            </div>
          </div>
          {!reciting &&
            mostWrong > 0 &&
            leaders.length === 1 &&
            sorted.length > 1 && (
              <p className="round-report-insight">
                本轮 {wrong} 道错题中，{leaders[0][0]}占 {mostWrong} 道。
              </p>
            )}
          <div className="round-report-bars">
            {sorted.map(([label, g]) => {
              const n = reciting ? g.read : g.correct + g.wrong + g.ungraded;
              const description = reciting
                ? `已读 ${g.read} 道`
                : `答对 ${g.correct} 道，答错 ${g.wrong} 道，待判分 ${g.ungraded} 道`;
              return (
                <div
                  key={label}
                  className="round-report-bar-row"
                  aria-label={label + "，" + description}
                >
                  <div>
                    {g.type ? (
                      <QuestionTypeBadge type={g.type} compact />
                    ) : (
                      <span>{label}</span>
                    )}
                    <small>
                      {reciting
                        ? n + " 道"
                        : `${g.correct} 对 · ${g.wrong} 错${g.ungraded ? " · " + g.ungraded + " 待判" : ""}`}
                    </small>
                  </div>
                  <div className="round-report-track" aria-hidden="true">
                    {reciting ? (
                      <i
                        className="rr-read"
                        style={{ width: (100 * g.read) / (read || 1) + "%" }}
                      />
                    ) : (
                      results.map(([key]) => (
                        <i
                          key={key}
                          className={"rr-" + key}
                          style={{ width: (100 * g[key]) / (n || 1) + "%" }}
                        />
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {!reciting && (
        <footer className="round-report-footer">
          <span>
            作答用时 <b>{duration(durationMs)}</b>
          </span>
          <span>
            平均每题 <b>{duration(durationMs / (answered || 1))}</b>
          </span>
          <small>每题按本轮最后一次提交统计</small>
        </footer>
      )}
    </section>
  );
}
