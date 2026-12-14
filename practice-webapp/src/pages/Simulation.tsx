import { scorePercent } from "../components/ExamRecordScore";
import type { Catalog, QuestionState } from "../../shared/types";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Checkbox,
  FormControlLabel,
  LinearProgress,
  Tab,
  Tabs,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft,
  ArrowRight,
  Clock3,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  ClipboardList,
  Flag,
  PencilLine,
  Search,
} from "lucide-react";
import type {
  ExamCheckpoint,
  ExamReviewState,
  ExamPaperSummary,
  ExamResult,
  ExamSession,

} from "../../shared/simulation";
import { examAnswered, examAnswerSections, examReviewOutcome, examSubjectScores } from "../../shared/simulation";
import { navigate, request, requestId, useResource } from "../api";
import { saveExamChange, type ExamChange } from "./save-exam-change";
import { ExamQuestionArticle, reviewLabels } from "./ExamQuestionArticle";
import { Loading } from "../components/Common";
import { QuestionTypeBadge } from "../components/QuestionTypeBadge";
import { PageHeaderContent } from "../components/PageHeaderContent";
import { AnswerCardStar } from "@/components/AnswerCardStar";
import { PwaUpdateNotice } from "../pwa/PwaProvider";
import { ExamHistory } from "./ExamHistory";
import "./Simulation.css";
const root = "/simulations";
const paperRecordIcons = {
  recorded: { Icon: CircleCheck, label: "已有成绩" },
  "in-progress": { Icon: PencilLine, label: "已答未交" },
  unanswered: { Icon: CircleDashed, label: "未作答" },
} satisfies Record<ExamPaperSummary["recordStatus"], { Icon: typeof CircleCheck; label: string }>;

function PaperRecordIcon({ status }: { status: ExamPaperSummary["recordStatus"] }) {
  const { Icon, label } = paperRecordIcons[status];
  return (
    <span className="exam-paper-icon" data-record-status={status} role="img" aria-label={label} title={label}>
      <Icon size={21} aria-hidden="true" />
    </span>
  );
}

type ReviewFilter = "all" | "wrong" | "starred";
const time = (seconds: number) =>
  `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
export function Simulation({ params, catalog, revision, changed }: {
  params: URLSearchParams; catalog: Catalog; revision: number; changed: () => void;
}) {
  const run = params.get("run");
  return run ? (
    <ExamRoom key={run} id={run} sourceNumber={params.get("question")} />
  ) : (
    <ExamLobby params={params} catalog={catalog} revision={revision} changed={changed} />
  );
}
function ExamScore({
  earned,
  gradeableScore,
}: Pick<ExamResult, "earned" | "gradeableScore">) {
  return (
    <span className="exam-score-values">
      <span className="exam-score-points">
        {earned}
        <small> / {gradeableScore}</small>
      </span>
      <span className="exam-score-rate">
        {gradeableScore > 0
          ? scorePercent.format(earned / gradeableScore)
          : "暂无可判分题目"}
      </span>
    </span>
  );
}

function ExamSubjectScores({
  rows,
}: {
  rows: ReturnType<typeof examSubjectScores>;
}) {
  return (
    <details className="exam-subjects" open>
      <summary>
        <ChevronRight size={16} aria-hidden="true" />
        <strong>各科得分</strong>
        <small>按得分率从低到高</small>
      </summary>
      <Table aria-label="各科得分">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">科目</TableHead>
            <TableHead scope="col">得分 / 可判分</TableHead>
            <TableHead scope="col">得分率</TableHead>
            <TableHead scope="col">答对</TableHead>
            <TableHead scope="col">错题</TableHead>
            <TableHead scope="col">不计分</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(
            ({
              subjectId,
              subject,
              earned,
              gradeableScore,
              rate,
              correct,
              wrong,
              ungraded,
            }) => (
              <TableRow key={subjectId}>
                <TableHead scope="row">{subject}</TableHead>
                <TableCell>
                  {earned} / {gradeableScore}
                </TableCell>
                <TableCell>
                  {rate === null ? (
                    "—"
                  ) : (
                    <span className="exam-subject-rate">
                      <progress max={1} value={rate} aria-hidden="true" />
                      {scorePercent.format(rate)}
                    </span>
                  )}
                </TableCell>
                <TableCell className={correct ? "correct" : undefined}>
                  {correct}
                </TableCell>
                <TableCell className={wrong ? "wrong" : undefined}>
                  {wrong}
                </TableCell>
                <TableCell className={ungraded ? "ungraded" : undefined}>
                  {ungraded}
                </TableCell>
              </TableRow>
            ),
          )}
        </TableBody>
      </Table>
    </details>
  );
}

function ExamLobby({ params, catalog, revision, changed }: {
  params: URLSearchParams; catalog: Catalog; revision: number; changed: () => void;
}) {
  const recordId = params.get("record");
  const historyPaperId = params.get("paper");
  const showHistory = params.get("tab") === "history" || !!recordId;
  const [focusRevision, setFocusRevision] = useState(0);
  const { data: papers, error, reload: refresh } = useResource(
    (signal) => showHistory
      ? Promise.resolve(undefined)
      : request<ExamPaperSummary[]>(`${root}/papers`, { signal }),
    [showHistory, revision, focusRevision],
    { domains: ["learning", "analytics"] },
  );
  const [minutes, setMinutes] = useState("120");
  const [selectedPaper, setSelectedPaper] = useState<ExamPaperSummary>();
  const [query, setQuery] = useState("");
  const [startError, setStartError] = useState("");
  const [busy, setBusy] = useState(false);
  const startRequest = useRef<
    { id: string; paperId: string; minutes: number } | undefined
  >(undefined);
  useEffect(() => {
    if (showHistory) return;
    const refetch = () => setFocusRevision(n => n + 1);
    window.addEventListener("focus", refetch);
    return () => window.removeEventListener("focus", refetch);
  }, [showHistory]);
  const start = async (p: ExamPaperSummary) => {
    const duration = Number(minutes);
    if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
      setStartError("请设置 1–480 分钟的整数时长");
      return;
    }
    setBusy(true);
    setStartError("");
    if (
      !startRequest.current ||
      startRequest.current.paperId !== p.id ||
      startRequest.current.minutes !== duration
    )
      startRequest.current = {
        id: requestId(),
        paperId: p.id,
        minutes: duration,
      };
    try {
      const s = await request<ExamSession>(`${root}/sessions`, {
        method: "POST",
        body: JSON.stringify(startRequest.current),
      });
      navigate("exams", { run: s.id });
    } catch (e) {
      setStartError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="exam-lobby">
      <div className="exam-lobby-nav">
        <Tabs value={showHistory ? "history" : "papers"} aria-label="模拟考试"
          onChange={(_, next) => navigate("exams", next === "history" ? { tab: "history" } : {})}>
          <Tab value="papers" label="试卷" />
          <Tab value="history" label="考试记录" />
        </Tabs>
        {!showHistory && papers && (
          <ul className="exam-status-key" aria-label="试卷作答状态图例">
            {Object.entries(paperRecordIcons).map(([status, { Icon, label }]) => (
              <li key={status} data-record-status={status}>
                <Icon size={15} aria-hidden="true" />{label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {showHistory && <ExamHistory catalog={catalog} revision={revision} changed={changed} recordId={recordId} paperId={historyPaperId} />}
      {papers && !showHistory && (
        <PageHeaderContent>
          <div className="exam-lobby-tools">
            <span className="exam-paper-count">共 {papers.length} 套</span>
            <TextField
              type="search"
              placeholder="搜索试卷"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              size="small"
              slotProps={{
                htmlInput: { "aria-label": "搜索试卷" },
                input: {
                  startAdornment: <Search size={16} aria-hidden="true" />,
                },
              }}
            />
          </div>
        </PageHeaderContent>
      )}
      {error && !showHistory && (
        <Alert
          severity="error"
          action={
            <Button variant="ghost" onClick={refresh}>
              重试
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      {!papers && !error && !showHistory && <Loading />}
      {papers && !showHistory && (
        <section className="exam-paper-list" aria-label="试卷列表">
          {papers
            .filter((p) =>
              p.title
                .toLocaleLowerCase()
                .includes(query.trim().toLocaleLowerCase()),
            )
            .map((p) => (
              <article className="exam-paper-row" key={p.id}>
                <PaperRecordIcon status={p.recordStatus} />
                <div className="exam-paper-info">
                  <h2>{p.title}</h2>
                  <div className="exam-paper-meta">
                    <span>{p.count} 题</span>
                    <span>{p.maxScore} 分</span>
                    <span>默认 {p.defaultMinutes} 分钟</span>
                    {p.gradeableCount < p.count && (
                      <span className="exam-pending">
                        {p.count - p.gradeableCount} 题待确认
                      </span>
                    )}
                  </div>
                </div>
                <div className="exam-paper-actions">
                  <Button variant="outline" size="sm" asChild>
                    <a href={`#/exams?tab=history&paper=${encodeURIComponent(p.id)}`}>
                      查看记录
                    </a>
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setSelectedPaper(p);
                      setMinutes(String(p.defaultMinutes));
                      setStartError("");
                      startRequest.current = undefined;
                    }}
                  >
                    开始考试
                  </Button>
                </div>
              </article>
            ))}
          {!papers.some((p) =>
            p.title
              .toLocaleLowerCase()
              .includes(query.trim().toLocaleLowerCase()),
          ) && (
            <p className="exam-list-empty">
              {papers.length ? "没有匹配的试卷" : "暂无试卷"}
            </p>
          )}
        </section>
      )}
      <Dialog
        open={!!selectedPaper}
        onClose={() => {
          if (!busy) setSelectedPaper(undefined);
        }}
        fullWidth
        maxWidth="xs"
        aria-labelledby="exam-start-title"
      >
        <DialogTitle id="exam-start-title">开始考试</DialogTitle>
        <DialogContent className="exam-start-dialog">
          <h3>{selectedPaper?.title}</h3>
          <p className="exam-muted">
            {selectedPaper?.count} 题 · 卷面 {selectedPaper?.maxScore} 分
          </p>
          <TextField
            label="考试时长（分钟）"
            type="number"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            slotProps={{ htmlInput: { min: 1, max: 480, step: 1 } }}
            size="small"
            fullWidth
            disabled={busy}
          />
          <p className="exam-muted">
            答题自动保存，离开页面仍会计时；可提前交卷，到时自动交卷。
          </p>
          {selectedPaper &&
            selectedPaper.gradeableCount < selectedPaper.count && (
              <p className="exam-muted">
                {selectedPaper.gradeableCount} 题计分（
                {selectedPaper.gradeableScore} 分），含已确定的补充答案；
                {selectedPaper.count - selectedPaper.gradeableCount}{" "}
                题有歧义或答案不确定，暂不计分。
              </p>
            )}
          {startError && <Alert severity="error">{startError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setSelectedPaper(undefined)}
          >
            取消
          </Button>
          <Button
            variant="default"
            disabled={busy}
            onClick={() => selectedPaper && start(selectedPaper)}
          >
            <Flag size={16} />

            {busy ? "正在开始…" : "确认开始"}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
function ExamRoom({
  id,
  sourceNumber,
}: {
  id: string;
  sourceNumber: string | null;
}) {
  const [session, setSession] = useState<ExamSession>();
  const sessionRef = useRef<ExamSession | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const [confirm, setConfirm] = useState(false);
  const [starsOnly, setStarsOnly] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [position, setPosition] = useState(0);
  const [cardOpen, setCardOpen] = useState(false);
  const paperPane = useRef<HTMLDivElement>(null);
  const numbersPane = useRef<HTMLDivElement>(null);
  const filterTarget = useRef<number | null>(null);
  const accept = useCallback((s: ExamSession) => {
    if (sessionRef.current && s.version < sessionRef.current.version) return;
    offset.current = s.serverNow - Date.now();
    sessionRef.current = s;
    setSession(s);
    setNow(Date.now());
  }, []);
  const reload = async () => {
    try {
      accept(
        await request<ExamSession>(
          `${root}/sessions/${encodeURIComponent(id)}`,
        ),
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void reload();
  }, [id]);
  useEffect(() => {
    if (session?.status !== "active") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [session?.status]);
  const perform = useCallback(
    async (change: ExamChange) => {
      const base = sessionRef.current;
      if (!base || lock.current) return;
      lock.current = true;
      setBusy(true);
      setError("");
      try {
        const { session, notice } = await saveExamChange(base, change);
        accept(session);
        setError(notice ?? "");
      } catch (e) {
        setError(`${(e as Error).message}。请核对本次操作后重试。`);
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [accept],
  );
  const saveReview = useCallback(
    async (number: number, patch: Partial<ExamReviewState>) => {
      const state = await request<QuestionState>(
        `${root}/sessions/${encodeURIComponent(id)}/questions/${number}/state`,
        {
          method: "PATCH",
          body: JSON.stringify(patch),
        },
      );
      setSession((previous) =>
        previous?.id === id
          ? {
              ...previous,
              paper: {
                ...previous.paper,
                questions: previous.paper.questions.map((q) =>
                  q.questionId === state.questionId
                    ? {
                        ...q,
                        review: { favorite: state.favorite, note: state.note },
                      }
                    : q,
                ),
              },
            }
          : previous,
      );
      return state;
    },
    [id],
  );
  const patch = useCallback(
    (data: Omit<ExamCheckpoint, "version">) => {
      void perform(data);
    },
    [perform],
  );
  const submit = () => {
    setConfirm(false);
    void perform("submit");
  };
  const remaining = session
    ? Math.max(
        0,
        Math.ceil(
          (session.deadline - (session.pausedAt ?? now + offset.current)) /
            1000,
        ),
      )
    : 0;
  useEffect(() => {
    if (session?.status === "active" && remaining === 0 && !busy && !error)
      submit();
  }, [remaining, session?.status, busy, error]);
  useEffect(() => {
    const onFocus = () => {
      if (!lock.current) void reload();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [id]);
  useEffect(() => {
    const prevent = (e: BeforeUnloadEvent) => {
      if (lock.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, []);
  const showQuestion = useCallback((index: number, focus = false) => {
    const pane = paperPane.current;
    const question = document.getElementById(`exam-question-${index}`);
    if (!pane || !question || !pane.contains(question)) return;
    pane.scrollTop = question.offsetTop;
    if (focus) question.focus({ preventScroll: true });
    setPosition(index);
  }, []);
  // A background refresh must never change the question being read.
  const status = session?.status;
  useLayoutEffect(() => {
    const current = sessionRef.current;
    if (!current || !paperPane.current) return;
    setCardOpen(false);
    if (status === "active") {
      let index = current.current;
      try {
        const saved = sessionStorage.getItem(`exam-cursor:${id}`);
        if (saved !== null && current.paper.questions[Number(saved)])
          index = Number(saved);
      } catch {
        /* Storage may be unavailable in private browsing. */
      }
      showQuestion(index);
    } else {
      const target = current.paper.questions.findIndex(
        (q) => q.number === Number(sourceNumber),
      );
      if (target >= 0) showQuestion(target);
      else {
        paperPane.current.scrollTop = 0;
        setPosition(0);
      }
    }
  }, [status, id, sourceNumber, showQuestion]);
  useLayoutEffect(() => {
    if (filterTarget.current !== null) {
      showQuestion(filterTarget.current);
      filterTarget.current = null;
    }
  }, [reviewFilter, showQuestion]);
  useEffect(() => {
    const pane = paperPane.current;
    if (!pane) return;
    const articles = pane.getElementsByTagName("article");
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!articles.length) return;
      const line = pane.scrollTop + 12;
      let first = 0,
        end = articles.length;
      while (first + 1 < end) {
        const mid = Math.floor((first + end) / 2);
        if (articles[mid].offsetTop <= line) first = mid;
        else end = mid;
      }
      const index = Number(articles[first].dataset.index);
      setPosition(index);
      if (status === "active") {
        try {
          sessionStorage.setItem(`exam-cursor:${id}`, String(index));
        } catch {
          /* Optional reading position. */
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      pane.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [status, id]);
  useLayoutEffect(() => {
    const grid = numbersPane.current;
    const button = grid?.querySelector<HTMLButtonElement>(
      '[aria-current="step"]',
    );
    if (!grid || !button || !grid.clientHeight) return;
    const bounds = grid.getBoundingClientRect();
    const current = button.getBoundingClientRect();
    if (current.top < bounds.top + 4)
      grid.scrollTop += current.top - bounds.top - 4;
    else if (current.bottom > bounds.bottom - 4)
      grid.scrollTop += current.bottom - bounds.bottom + 4;
  }, [status, position, reviewFilter, starsOnly, cardOpen]);
  if (!session)
    return (
      <>
        <PwaUpdateNotice />
        {error ? (
          <Alert
            severity="error"
            action={
              <Button variant="ghost" onClick={reload}>
                重新加载
              </Button>
            }
          >
            {error}
          </Alert>
        ) : (
          <Loading />
        )}
        <Button variant="ghost" onClick={() => navigate("exams")}>
          返回考试列表
        </Button>
      </>
    );
  if (session.status === "paused") {
    return (
      <section className="exam-room" aria-label="考试已暂停">
        <PwaUpdateNotice />
        <Button
          variant="ghost"
          onClick={() => navigate("exams")}
          disabled={busy}
        >
          <ArrowLeft size={15} />
          考试列表
        </Button>
        <div className="exam-toolbar">
          <div>
            <h1>{session.title} · 已暂停</h1>
            <span className="exam-muted">
              已答 {session.answered}/{session.count} 道
            </span>
          </div>
          <div className="exam-timer-actions">
            <div className="exam-timer" role="timer" aria-label="剩余时间">
              <Clock3 size={19} />
              <div>
                <small>剩余时间</small>
                <strong>{time(remaining)}</strong>
              </div>
            </div>
            <Button
              variant="default"
              disabled={busy}
              onClick={() => void perform("resume")}
            >
              恢复计时
            </Button>
          </div>
        </div>
        {error && (
          <Alert
            severity="error"
            action={
              <Button variant="ghost" onClick={reload}>
                重新加载
              </Button>
            }
          >
            {error}
          </Alert>
        )}
      </section>
    );
  }
  const active = session.status === "active";
  const disabled = busy || (active && remaining === 0);
  const jump = (index: number) => {
    setCardOpen(false);
    showQuestion(index, true);
    if (active && !disabled) patch({ current: index });
  };
  const result = session.result;
  const grades = new Map(result?.items.map((item) => [item.number, item]));
  const unsortedEntries = session.paper.questions.map((question, index) => {
    const answered = examAnswered(
      question,
      session.selections[question.number],
    );
    return {
      question,
      index,
      answered,
      starred: session.starred.includes(question.number),
      outcome: result
        ? examReviewOutcome(grades.get(question.number), question.answerStatus, session.origin === "external")
        : undefined,
    };
  });
  const cardSections = examAnswerSections(session.paperId, unsortedEntries);
  const entries = cardSections.flatMap((group) => group.entries);
  const pendingCount = entries.filter((entry) => entry.outcome === "ungraded").length;
  const unknownCount = entries.filter((entry) => entry.outcome === "unknown").length;
  const wrongEntries = entries.filter((entry) => entry.outcome === "wrong");
  const unansweredWrong = wrongEntries.filter(
    ({ question }) => grades.get(question.number)?.answerKnown !== false && !session.selections[question.number]?.some(Boolean),
  ).length;
  const starredEntries = entries.filter((entry) => entry.starred);
  const filter = result ? reviewFilter : starsOnly ? "starred" : "all";
  const groups = { all: entries, wrong: wrongEntries, starred: starredEntries };
  const visible = groups[filter];
  const shown = new Set(visible.map((entry) => entry.index));
  const navigation = result ? visible : entries;
  const cursor = navigation.findIndex((entry) => entry.index === position);
  const filterReview = (next: ReviewFilter) => {
    const matches = groups[next];
    if (!matches.length) return;
    if (next === reviewFilter) return;
    filterTarget.current = matches.some((entry) => entry.index === position)
      ? position
      : matches[0].index;
    setReviewFilter(next);
  };
  return (
    <div className="exam-room exam-reader" data-active-exam={active || undefined}>
      <header className="exam-toolbar">
        <div className="exam-title-block">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate("exams", { tab: "history" })}
            disabled={busy}
          >
            <ArrowLeft size={15} />
            考试记录{active ? "（计时继续）" : ""}
          </Button>
          <h1>{session.title}</h1>
        </div>
        <div className="exam-timer-actions">
          {active ? (
            <div
              className={`exam-timer ${remaining < 300 ? "urgent" : ""}`}
              role="timer"
              aria-label="剩余时间"
            >
              <Clock3 size={19} />
              <div>
                <small>剩余时间</small>
                <strong>{time(remaining)}</strong>
              </div>
            </div>
          ) : (
            <Chip
              label={
                session.submitReason === "timeout" ? "已到时交卷" : "已交卷"
              }
              variant="outlined"
              size="small"
            />
          )}
          {active && (
            <Button
              variant="default"
              onClick={() => setConfirm(true)}
              disabled={disabled}
            >
              提前交卷
            </Button>
          )}
        </div>
      </header>
      <PwaUpdateNotice hint={active ? "可在交卷后刷新" : undefined} />
      {active && (
        <div className="exam-progress">
          <LinearProgress
            variant="determinate"
            value={(session.answered / session.count) * 100}
          />
          <span role="status">
            {busy ? "正在保存…" : error ? "请核对进度" : "已保存"} · 已答 {session.answered}/
            {session.count} · 星标 {session.starred.length}
          </span>
        </div>
      )}
      {error && (
        <Alert
          severity="error"
          action={
            <Button variant="ghost" disabled={busy} onClick={reload}>
              重新加载
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <div className="exam-layout">
        <div
          className="exam-paper-scroll"
          role="region"
          aria-label="试卷"
          tabIndex={0}
          ref={paperPane}
        >
          {result && (
            <section className="exam-result" aria-label="考试结果">
              <div className="exam-result-score">
                <span>已判分得分</span>
                <ExamScore
                  earned={result.earned}
                  gradeableScore={result.gradeableScore}
                />
              </div>
              <div className="exam-result-counts" aria-label="逐题结果统计">
                <span className="correct">
                  答对 <b>{result.correct}</b>
                </span>
                <button
                  type="button"
                  className="wrong"
                  disabled={!wrongEntries.length}
                  aria-label={
                    reviewFilter === "wrong"
                      ? "查看全部题目"
                      : `查看 ${wrongEntries.length} 道错题`
                  }
                  aria-pressed={reviewFilter === "wrong"}
                  onClick={() =>
                    filterReview(reviewFilter === "wrong" ? "all" : "wrong")
                  }
                >
                  错题 <b>{wrongEntries.length}</b>
                  {unansweredWrong > 0 && (
                    <small>含 {unansweredWrong} 道未作答</small>
                  )}
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
                {(pendingCount > 0 || unknownCount === 0) && (
                  <span className="ungraded">{reviewLabels.ungraded} <b>{pendingCount}</b></span>
                )}
                {unknownCount > 0 && (
                  <span className="unknown">{reviewLabels.unknown} <b>{unknownCount}</b></span>
                )}
              </div>
              {wrongEntries.length > 0 && (
                <a
                  className="exam-wrong-link"
                  href={`#/wrong?source=mock&exam=${encodeURIComponent(id)}&filter=all-wrong`}
                >
                  在错题本查看本场错题
                </a>
              )}
              {(session.origin !== "external" || !result.ungraded) && <ExamSubjectScores
                rows={examSubjectScores(session.paper.questions, grades)}
              />}
            </section>
          )}
          {navigation.map(({ question, index, starred, outcome }) => (
            <ExamQuestionArticle
              key={question.number}
              q={question}
              index={index}
              count={session.count}
              selected={session.selections[question.number]}
              starred={starred}
              active={active}
              disabled={disabled}
              outcome={outcome}
              grade={grades.get(question.number)}
              patch={patch}
              saveReview={saveReview}
            />
          ))}
        </div>
        <aside
          className={`exam-answer-card ${cardOpen ? "expanded" : ""}`}
          aria-label="答题卡"
          onKeyDown={(e) => {
            if (cardOpen && e.key === "Escape") {
              setCardOpen(false);
              e.currentTarget
                .querySelector<HTMLButtonElement>(".exam-card-toggle")
                ?.focus();
            }
          }}
        >
          <h2>答题卡</h2>
          <button
            className="exam-card-toggle"
            aria-expanded={cardOpen}
            aria-controls="exam-card-body"
            onClick={() => setCardOpen(!cardOpen)}
          >
            <ClipboardList aria-hidden="true" size={18} /> 答题卡
            <small>
              第 {session.paper.questions[position]?.number} / {session.count}{" "}
              题
            </small>
            <ChevronRight aria-hidden="true" size={16} />
          </button>
          <div className="exam-card-body" id="exam-card-body">
            {result ? (
              <>
                <div
                  className="exam-review-filters segmented-options"
                  role="group"
                  aria-label="筛选答题卡"
                >
                  {(["all", "wrong", "starred"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      className="segmented-option"
                      aria-pressed={filter === key}
                      disabled={!groups[key].length}
                      onClick={() => filterReview(key)}
                    >
                      {
                        {
                          all: "全部",
                          wrong: "只看错题",
                          starred: "只看星标题",
                        }[key]
                      }
                    </button>
                  ))}
                </div>
                <div className="exam-review-legend">
                  {(
                    Object.keys(reviewLabels) as (keyof typeof reviewLabels)[]
                  ).filter((key) =>
                    (key !== "unknown" || unknownCount > 0) &&
                    (key !== "ungraded" || pendingCount > 0 || unknownCount === 0)
                  ).map((key) => (
                    <span key={key} className={key}>
                      {reviewLabels[key]}
                    </span>
                  ))}
                  {session.origin !== "external" && <span className="exam-star-key"><AnswerCardStar outline />考中星标</span>}
                  <span className="exam-star-key"><AnswerCardStar />已收藏</span>
                </div>
              </>
            ) : (
              <>
                <div className="exam-card-legend">
                  <span className="answered">已答</span>
                  <span className="unanswered">未答</span>
                  <span className="exam-star-key"><AnswerCardStar outline />星标</span>
                </div>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={starsOnly}
                      onChange={(e) => setStarsOnly(e.target.checked)}
                    />
                  }
                  label="只看星标题"
                />
                {starsOnly && !session.starred.length && (
                  <p className="exam-muted">暂无星标题。</p>
                )}
              </>
            )}
            <div ref={numbersPane} className="exam-card-numbers">
              {cardSections.map(({ section, entries: sectionEntries }) => {
                const group = sectionEntries.filter(({ index }) => shown.has(index));
                return (
                  group.length > 0 && (
                    <div key={sectionEntries[0].question.number} className="exam-number-group">
                      <h3>
                        <QuestionTypeBadge type={section} compact />
                      </h3>
                      <div className="exam-number-grid">
                        {group.map(
                          ({
                            question: q,
                            index: i,
                            starred,
                            answered,
                            outcome,
                          }) => (
                            <button
                              key={q.number}
                              disabled={disabled}
                              aria-label={`跳转第 ${q.number} 题${starred ? "，星标" : ""}${!active && q.review?.favorite ? "，已收藏" : ""}，${outcome ? reviewLabels[outcome] : answered ? "已答" : "未答"}`}
                              aria-current={i === position ? "step" : undefined}
                              className={`${outcome || (answered ? "answered" : "")} ${i === position ? "current" : ""}`}
                              onClick={() => jump(i)}
                            >
                              {q.number}
                              {starred && <AnswerCardStar outline />}
                              {!active && q.review?.favorite && <AnswerCardStar />}
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                  )
                );
              })}
            </div>
            <div className="exam-question-nav">
              <Button
                variant="ghost"
                disabled={cursor <= 0 || disabled}
                onClick={() => jump(navigation[cursor - 1].index)}
              >
                <ArrowLeft size={17} />
                上一题
              </Button>
              <span>
                {result && reviewFilter === "wrong" && "错题 "}
                {cursor + 1} / {navigation.length}
              </span>
              <Button
                variant="ghost"
                disabled={
                  cursor < 0 || cursor >= navigation.length - 1 || disabled
                }
                onClick={() => jump(navigation[cursor + 1].index)}
              >
                下一题
                <ArrowRight size={17} />
              </Button>
            </div>
          </div>
        </aside>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)}>
        <DialogTitle>确认提前交卷</DialogTitle>
        <DialogContent>
          <p>
            已答 {session.answered}/{session.count} 题，还有{" "}
            {session.count - session.answered} 题未完成。
          </p>
          <p>
            星标题 {session.starred.length}{" "}
            道。交卷后答案将锁定，可查看结果与解析。
          </p>
        </DialogContent>
        <DialogActions>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            继续答题
          </Button>
          <Button variant="default" onClick={submit} disabled={disabled}>
            确认交卷
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
