import { Markdown } from "../components/Markdown";
import { scrollAppToTop } from "../pwa/app-scroll";
import { QuestionLinkActions } from "../components/QuestionLinkActions";
import "../components/AnswerChoice.css";
import { PaperAnswerReference, QuestionSources } from "../components/QuestionSources";
import { RoundProgress, RoundDetails } from "../practice/RoundProgress";
import { PracticeAnswerCard, useRecitationProgress } from "../practice/PracticeAnswerCard";
import { PageHeaderContent } from "../components/PageHeaderContent";
import { RecitationAnswer } from "../practice/RecitationAnswer";
import "../practice/recitation.css";
import {
  collectionLabels as savedCollectionLabels,
  type Collection,
} from "../../shared/collections";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Alert, Collapse, IconButton, Snackbar, Tooltip } from "@/components/controls";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  History,
  List,
  RotateCcw,
  Save,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import type {
  Attempt,
  Catalog,
  QuestionState,
  QuestionDetail,
} from "../../shared/types";
import { isGradeableAnswerStatus } from "../../shared/types";
import { ATTEMPT_STATUSES, mergedSelection, type AttemptStatus } from "../../shared/practice";
import {
  api,
  ApiError,
  formatDate,
  navigate,
  requestId,
  startPractice,
  useResource,
} from "../api";
import {
  AnswerStatus,
  Empty,
  ErrorState,
  Loading,
  Panel,
  typeLabels,
} from "../components/Common";
import { CodexDialog } from "../components/CodexDialog";
import { ObsidianDialog } from "../components/ObsidianDialog";
import { QuestionEditorDialog } from "../components/QuestionEditorDialog";
import { invalidateReads } from "../read-cache";
import {
  QuestionAttributes,
  QuestionBankLabels,
  LearningLabels,
  SimulationSourceLinks,
} from "../components/QuestionLabels";
import { PracticeDock } from "../components/PracticeDock";
import { RandomPracticeDialog } from "../components/RandomPracticeDialog";
import { CorrectionPracticeDialog } from "../components/CorrectionPracticeDialog";
import {
  correctionFilterLabels,
  isCorrectionFilter,
} from "../../shared/wrong-review";
import "../practice/practice-round.css";
import { usePracticeRound } from "../practice/usePracticeRound";
import { practiceEntry } from "../practice/entry";
import { usePracticeQuestion } from "../practice/usePracticeQuestion";
import { usePwa } from "../pwa/PwaProvider";
import { PAST_BANK } from "../../shared/past-exams";
import { pastFilters } from "../questions/past-filters";
import { browseOrigin } from "../questions/browse-navigation";
import { useQuestionNavigation } from "../questions/useQuestionNavigation";

type BrowseDraft = {
  revision: string;
  selected: string[];
  note: string;
  result?: Attempt;
  elapsedMs: number;
  dirty: boolean;
};

function feedbackOutcome(attempt: Attempt | undefined) {
  if (!attempt) return undefined;
  if (attempt.correct === null) return "pending";
  if (!attempt.correct) return "wrong";
  return attempt.mode === "correction" ? "corrected" : "correct";
}

const collectionLabels: Record<string, string> = {
  correct: "正确（从未答错）",
  ungraded: "已作答 · 待判分",
  wrong: "未订正错题",
  corrected: "已订正错题",
  "all-wrong": "全部错题",
  "correction-failed": "订正仍错",
  favorites: "收藏题目",
  "answer-provisional": "答案待验证",
};

export function Practice({
  params,
  catalog,
  changed,
  embedded = false,
  dockContainer,
  dockDisabled = false,
  embeddedRecitation = false,
  onNextRecommendation,
  initialQuestion,
}: {
  params: URLSearchParams;
  catalog: Catalog;
  changed: () => void;
  embedded?: boolean;
  dockContainer?: HTMLElement | null;
  dockDisabled?: boolean;
  embeddedRecitation?: boolean;
  onNextRecommendation?: () => void;
  initialQuestion?: QuestionDetail;
}) {
  const { offline } = usePwa();
  const single = !embedded && practiceEntry(params) === "question";
  const origin = single ? browseOrigin(params) : undefined;
  const browsing = !!origin;
  const offlinePreview = !embedded && offline && !params.get("round");
  const runtime = usePracticeRound(
    params,
    !embedded && !single && !offlinePreview,
  );
  const round = runtime.round;
  const previousRound = useRef<{ id: string; status: string } | undefined>(
    undefined,
  );
  const [celebrating, setCelebrating] = useState(false);
  useLayoutEffect(() => {
    const previous = previousRound.current;
    previousRound.current = round && { id: round.id, status: round.status };
    if (
      round?.status !== "completed" ||
      !round.total ||
      previous?.id !== round.id ||
      previous.status !== "active"
    ) {
      setCelebrating(false);
      return;
    }
    setCelebrating(true);
    scrollAppToTop();
    const timer = window.setTimeout(() => setCelebrating(false), 2400);
    return () => window.clearTimeout(timer);
  }, [round?.id, round?.status]);
  const showRoundReport = () => {
    const report = document.getElementById("round-report");
    if (report) {
      report.scrollIntoView({ block: "start", behavior: "instant" });
      report.focus({ preventScroll: true });
    } else navigate("overview");
  };
  const recitationActivity = round?.activity === "recitation" || (embedded && embeddedRecitation);
  const effectiveParams = round
    ? new URLSearchParams(round.parameters)
    : params;
  const feedbackRef = useRef<HTMLDivElement>(null);
  // The overview entry completes the whole bank from persisted answer history.
  // Review links and their individual filters must not narrow this queue.
  const coverage = !single && effectiveParams.get("mode") === "coverage";
  const initialId = coverage ? "" : effectiveParams.get("id") || "";
  const bank = coverage ? "" : effectiveParams.get("bank") || "";
  const subject = coverage ? "" : effectiveParams.get("subject") || "";
  const paper = coverage ? "" : effectiveParams.get("paper") || "";
  const paperOptions = useResource(
    (signal) =>
      paper
        ? api.questionPapers({ bankId: bank, subjectId: subject }, signal)
        : Promise.resolve([]),
    [bank, subject, paper],
    { domains: ["content"] },
  );
  const selectedPaper = paperOptions.data?.find((item) => item.id === paper);
  const paperLabel = paper
    ? bank === PAST_BANK
      ? pastFilters(paperOptions.data, paper).label
      : (selectedPaper?.name ?? "指定套卷")
    : "";
  const chapter = coverage ? "" : effectiveParams.get("chapter") || "";
  const filter = coverage ? "all" : effectiveParams.get("filter") || "all";
  const reviewSource = coverage
    ? ""
    : effectiveParams.get("reviewSource") || "";
  const exam = coverage ? "" : effectiveParams.get("exam") || "";
  const collection = coverage ? "" : effectiveParams.get("collection") || "";
  const sort = coverage ? "" : effectiveParams.get("sort") || "";
  const type = coverage ? "" : effectiveParams.get("type") || "";
  const query = coverage ? "" : effectiveParams.get("q") || "";
  const random =
    !single && !coverage && effectiveParams.get("random") === "true";
  const requestedAttemptStatus = effectiveParams.get("attemptStatus");
  const attemptStatus: AttemptStatus = coverage
    ? "unattempted"
    : ATTEMPT_STATUSES.includes(requestedAttemptStatus as AttemptStatus)
      ? (requestedAttemptStatus as AttemptStatus)
      : filter === "unattempted"
        ? "unattempted"
        : "all";
  const verifiedOnly =
    !coverage && effectiveParams.get("verifiedOnly") === "true";
  const scopeFilter = filter === "unattempted" && !collection ? "all" : filter;
  const correctionFilter = isCorrectionFilter(scopeFilter)
    ? scopeFilter
    : undefined;
  const correctionRound =
    !single &&
    !embedded &&
    !recitationActivity &&
    !coverage &&
    !collection &&
    !!correctionFilter;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const scopeExams = useResource(
    (signal) =>
      settingsOpen && exam ? api.wrongExamOptions(signal) : Promise.resolve([]),
    [settingsOpen, exam],
  );
  const index = embedded ? 0 : (round?.currentIndex ?? 0);
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<Attempt>();
  const [sessionAttempts, setSessionAttempts] = useState<Attempt[]>([]);
  const submissionIdentity = useRef<{ requestId: string; durationMs: number } | null>(null);
  const [localState, setLocalState] = useState<QuestionState>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [navigatingQuestion, setNavigatingQuestion] = useState(false);
  const browseDrafts = useRef(new Map<string, BrowseDraft>());
  const [error, setError] = useState("");
  const [staleQuestion, setStaleQuestion] = useState(false);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const assistant = useResource(api.health, [], { domains: ["settings"] });
  const cli = import.meta.env.MODE !== "native" && assistant.data?.assistantMode === "cli";
  const [codex, setCodex] = useState<"explain" | "yanki">();
  const [obsidianOpen, setObsidianOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorToast, setEditorToast] = useState("");
  const [liveEditedId, setLiveEditedId] = useState("");
  const hotReloadRef = useRef<{
    questionId: string;
    revision: string;
    previousSelected: string[];
    previousResultId?: number;
    previousNote: string;
  }>(undefined);
  const started = useRef(Date.now());
  const ids =
    embedded || single || offlinePreview
      ? initialId
        ? [initialId]
        : []
      : (round?.ids ?? []);
  const id = ids[index] || "";
  const activeQuestionId = useRef(id);
  activeQuestionId.current = id;
  const neighbors = useQuestionNavigation(id, params, browsing && !offline);
  const phase = embedded ? "answer" : round?.current.phase;
  const attemptId = embedded ? undefined : round?.current.attempt?.id;
  const question = usePracticeQuestion(
    id,
    !embedded && phase === "feedback" && liveEditedId !== id
      ? (round?.current.attempt?.gradingRevision ??
          round?.current.attempt?.questionRevision)
      : undefined,
    runtime.generation,
    initialQuestion,
    browsing,
    phase === "feedback" ? ids[index + 1] : undefined,
  );
  const q = question.data;
  // An explicit in-place refresh supplies its own selection instead of restoring
  // the feedback cached for Back/Forward navigation.
  const acceptQuestion = (updated: QuestionDetail, nextSelected: string[], resultId?: number) => {
    hotReloadRef.current = {
      questionId: updated.id,
      revision: updated.revision,
      previousSelected: nextSelected,
      previousResultId: resultId,
      previousNote: note,
    };
    question.accept(updated);
  };
  // A saved round keeps the first disclosure stable across navigation and devices.
  const view = useMemo(() => ({ token: round?.id ?? requestId(), questionId: id }), [id, recitationActivity, round?.id, index]);
  const recitationMode = useResource(
    (signal) => recitationActivity && q?.id === id
      ? api.recitationPrompt(id, view.token, signal).then((response) => ({ ...response, token: view.token, questionId: id }))
      : Promise.resolve(null),
    [view, q?.id],
  );
  const mode = recitationMode.data?.token === view.token && recitationMode.data.questionId === id ? recitationMode.data : null;
  const recitationProgress = useRecitationProgress(round, !!mode);
  const reciting = recitationActivity && mode?.review === false;
  const recitationReview = recitationActivity && mode?.review === true;
  const recitationCorrection = recitationReview && !!q?.state.wrong;
  useLayoutEffect(() => {
    if (q && !embedded) scrollAppToTop();
  }, [q?.id, embedded]);
  // Restore the new question's draft before paint, never show the previous
  // selection (or an empty selection) for a frame during a handoff.
  useLayoutEffect(() => {
    if (!q) return;
    const hot = hotReloadRef.current;
    if (hot && hot.questionId === q.id && hot.revision === q.revision) {
      hotReloadRef.current = undefined;
      setLocalState(q.state);
      setNote(hot.previousNote);
      setError("");
      setStaleQuestion(false);
      if (hot.previousResultId !== undefined) {
        const updatedAttempt = q.history.find(
          (item) => item.id === hot.previousResultId,
        );
        if (updatedAttempt) {
          setSelected(updatedAttempt.selected);
          setResult(updatedAttempt);
          setSessionAttempts((prev) =>
            prev.map((item) =>
              item.id === updatedAttempt.id ? updatedAttempt : item,
            ),
          );
        }
      } else {
        const validKeys = new Set(q.options.map((item) => item.key));
        const kept =
          q.type === "short"
            ? hot.previousSelected
            : hot.previousSelected.filter((key) => validKeys.has(key));
        setSelected(kept);
        submissionIdentity.current = null;
        if (!embedded && round) {
          runtime.stage({
            selected: kept,
            note: hot.previousNote === q.state.note ? null : hot.previousNote,
            questionRevision: q.revision,
            requestId: round.current.requestId,
            elapsedMs: Math.min(
              604800000,
              Math.max(0, Date.now() - started.current),
            ),
            phase: "answer",
          });
        }
      }
      return;
    }
    setEditorOpen(false);
    if (liveEditedId && liveEditedId !== q.id) setLiveEditedId("");
    setSelected([]);
    setResult(undefined);
    setSessionAttempts([]);
    submissionIdentity.current = null;
    setError("");
    setStaleQuestion(false);
    setNotice("");
    setHistoryOpen(false);
    setObsidianOpen(false);
    setCodex(undefined);
    started.current = Date.now() - (round?.current.elapsedMs ?? 0);
    setLocalState(q.state);
    const checkpoint = embedded ? undefined : round?.current;
    setNote(checkpoint?.note ?? q.state.note);
    if (checkpoint?.phase === "feedback" && checkpoint.attempt) {
      setSelected(checkpoint.attempt.selected);
      setResult(checkpoint.attempt);
    } else if (checkpoint?.questionRevision === q.revision) {
      setSelected(checkpoint.selected);
    } else if (checkpoint?.selected.length) {
      setNotice("题目已有修订，已清空旧版选择，请重新作答；笔记草稿已保留。");
    }
    const draft = browsing ? browseDrafts.current.get(q.id) : undefined;
    if (draft) {
      setNote(draft.note);
      if (draft.revision === q.revision) {
        setSelected(draft.selected);
        setResult(draft.result);
        started.current = Date.now() - draft.elapsedMs;
      }
    }
  }, [q, id, runtime.generation]);
  // Grading returns the saved attempt and learning state. It doesn't require
  // replacing the question with a loading screen or reading it again.
  useLayoutEffect(() => {
    const attempt = round?.current.attempt;
    if (!embedded && phase === "feedback" && attempt) {
      setSelected(attempt.selected);
      setResult(attempt);
    }
  }, [phase, attemptId]);
  const state = localState?.questionId === id ? localState : q?.state;
  // Cleanup captures the departing card even for native browser Back/Forward.
  // It writes only to a bounded in-memory buffer, never a practice checkpoint.
  useLayoutEffect(() => {
    if (!browsing || !q || localState?.questionId !== id) return;
    const elapsedStart = started.current;
    return () => {
      browseDrafts.current.delete(q.id);
      browseDrafts.current.set(q.id, {
        revision: q.revision,
        selected,
        note,
        result,
        elapsedMs: Date.now() - elapsedStart,
        dirty: note !== localState.note || (!result && selected.length > 0),
      });
      while (browseDrafts.current.size > 20)
        browseDrafts.current.delete(browseDrafts.current.keys().next().value!);
    };
  }, [browsing, q, id, localState, selected, note, result]);
  const stageDraft = (nextSelected = selected, nextNote = note) => {
    if (embedded || !q || !round || (recitationActivity && !recitationReview)) return;
    runtime.stage({
      selected: nextSelected,
      note: nextNote === q.state.note ? null : nextNote,
      questionRevision: q.revision,
      requestId: round.current.requestId,
      elapsedMs: Math.min(604800000, Math.max(0, Date.now() - started.current)),
      phase: result ? "feedback" : "answer",
    });
  };
  const choose = (next: string[]) => {
    setSelected(next);
    stageDraft(next);
    submissionIdentity.current = null;
  };
  const saveState = async (patch: { favorite?: boolean; note?: string }) => {
    if (!q) return;
    setError("");
    try {
      const saved = round && patch.favorite !== undefined
        ? await runtime.saveFavorite(q.id, patch.favorite)
        : await api.state(q.id, patch);
      changed();
      if (activeQuestionId.current !== id) return;
      setLocalState(saved);
      if ("note" in patch) setNotice("笔记已保存");
    } catch (reason) {
      if (activeQuestionId.current === id) setError((reason as Error).message);
    }
  };
  const applyResetQuestion = (
    updated: QuestionDetail,
    deletedAttempts: number,
    savedWithMarkdown = false,
  ) => {
    setLiveEditedId(updated.id);
    setSelected([]);
    setResult(undefined);
    setSessionAttempts([]);
    submissionIdentity.current = null;
    started.current = Date.now();
    acceptQuestion(updated, []);
    invalidateReads(true, "all");
    changed();
    if (!embedded && round) {
      void runtime.reload();
    }
    setEditorToast(
      savedWithMarkdown
        ? `已保存修改并重置本题 ${deletedAttempts} 次作答记录`
        : `已重置本题 ${deletedAttempts} 次作答记录`,
    );
  };
  const resetQuestionHistory = async () => {
    if (!q || !state?.attempts || busy || offline) return;
    if (
      !window.confirm(
        `确定清空本题全部 ${state.attempts} 次作答记录吗？（收藏和个人笔记会保留）`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const cleared = await api.resetQuestionAttempts(q.id);
      if (activeQuestionId.current !== id) return;
      applyResetQuestion(cleared.question, cleared.deletedAttempts, false);
    } catch (reason) {
      if (activeQuestionId.current === id) setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (!q || !selected.length || busy || reciting || (recitationActivity && !recitationReview)) return;
    if (!q.revision) {
      setError("此题缓存版本过旧，请重新载入本题后作答；答案尚未保存。");
      setStaleQuestion(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const elapsedMs = Math.min(604800000, Math.max(0, Date.now() - started.current));
      let checkpoint = round;
      if (!embedded && round && (!recitationActivity || recitationReview)) {
        checkpoint = await runtime.flush();
        if (!checkpoint || runtime.deleted)
          throw new Error("这轮练习已删除，请返回题库开始新一轮。");
      }
      const submission: Parameters<typeof api.attempt>[1] = {
        selected,
        questionRevision: q.revision,
        mode:
          recitationCorrection || state?.wrong || (!collection && correctionFilter)
            ? "correction"
            : "practice",
        ...(submissionIdentity.current ??= {
          durationMs: elapsedMs,
          requestId: checkpoint?.current.requestId ?? requestId(),
        }),
        ...(checkpoint ? { roundId: checkpoint.id } : {}),
      };
      const value = await api.attempt(q.id, submission).catch((reason) => {
        // A lost grading response is safe to request again with the same submission ID.
        if (!checkpoint || navigator.onLine === false ||
            (reason instanceof ApiError && reason.status < 500))
          throw reason;
        return api.attempt(q.id, submission);
      });
      changed();
      if (activeQuestionId.current !== id) return;
      if (value.round) await runtime.accept(value.round);
      setResult(value.attempt);
      setSessionAttempts((current) => [
        value.attempt,
        ...current.filter((item) => item.id !== value.attempt.id),
      ]);
      submissionIdentity.current = null;
      setLocalState(value.state);
    } catch (reason) {
      if (activeQuestionId.current !== id) return;
      if (
        !embedded &&
        round &&
        reason instanceof ApiError &&
        [404, 410].includes(reason.status)
      ) {
        await runtime.handleDeleted();
        return;
      }
      if (round && reason instanceof ApiError && reason.status === 409 &&
          reason.message.includes("请先保存本轮作答草稿")) {
        runtime.reload();
        return;
      }
      setError((reason as Error).message);
      if (
        reason instanceof ApiError &&
        reason.status === 409 &&
        reason.message.includes("题目已更新")
      )
        setStaleQuestion(true);
    } finally {
      setBusy(false);
    }
  };
  const returnRoute =
    origin ??
    (collection
      ? "favorites"
      : isCorrectionFilter(filter)
        ? "wrong"
        : filter === "favorites"
          ? "favorites"
          : "library");
  const returnParams = {
    ...(bank ? { bank } : {}),
    ...(subject ? { subject } : {}),
    ...(chapter ? { chapter } : {}),
    ...(paper ? { paper } : {}),
    filter,
    ...(type ? { type } : {}),
    ...(query ? { q: query } : {}),
    ...(reviewSource ? { source: reviewSource } : {}),
    ...(reviewSource === "bank" && effectiveParams.get("practiceOnly") === "true"
      ? { practiceOnly: "true" }
      : {}),
    ...(exam ? { exam } : {}),
    ...(collection ? { collection, sort } : {}),
    ...(origin ? { page: params.get("page") || "1" } : {}),
  };
  const retryCurrentQuestion = async () => {
    if (!q || busy || offline) return;
    const target = q.id;
    const sourceHash = window.location.hash;
    setBusy(true);
    setError("");
    try {
      const latest = await question.prepare(target);
      if (activeQuestionId.current !== id || window.location.hash !== sourceHash) return;
      if (!embedded && round && (!recitationActivity || recitationReview)) {
        await runtime.move(target, true);
      } else {
        acceptQuestion(latest, []);
      }
      if (activeQuestionId.current !== id || window.location.hash !== sourceHash) return;
      setSelected([]);
      setResult(undefined);
      submissionIdentity.current = null;
      started.current = Date.now();
      setNotice("");
      if (!embedded) scrollAppToTop();
      else feedbackRef.current?.closest(".question-panel")?.scrollIntoView({ block: "start" });
    } catch (reason) {
      if (activeQuestionId.current === id) setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const moveBrowse = async (targetId: string | null | undefined) => {
    if (!browsing || !targetId || !q || busy || offline) return;
    const sourceHash = window.location.hash;
    setBusy(true);
    setNavigatingQuestion(true);
    setError("");
    try {
      await Promise.all([
        question.prepare(targetId),
        neighbors.prepare(targetId),
      ]);
      // Leaving the page while a read is pending must not navigate back into it.
      if (window.location.hash !== sourceHash) return;
      navigate("practice", { ...Object.fromEntries(params), id: targetId });
    } catch (reason) {
      if (window.location.hash === sourceHash)
        setError((reason as Error).message);
    } finally {
      setBusy(false);
      setNavigatingQuestion(false);
    }
  };
  const move = async (position: number, reviewed = false) => {
    if (!ids[position] || busy) return false;
    if (position === index && !reviewed) return true;
    setBusy(true);
    setNavigatingQuestion(true);
    setError("");
    try {
      // Feedback is already saved. A changed note has its own staged checkpoint.
      if (phase !== "feedback") stageDraft();
      await Promise.all([question.prepare(ids[position]), runtime.flush()]);
      await runtime.move(ids[position], false, reviewed);
      return true;
    } catch (reason) {
      setError((reason as Error).message);
      return false;
    } finally {
      setBusy(false);
      setNavigatingQuestion(false);
    }
  };
  const selectedBank = catalog.banks.find((item) => item.id === bank);
  const selectedSubject = (selectedBank?.subjects ?? catalog.subjects).find(
    (item) => item.id === subject,
  );
  const scopeLabels = [
    ...(reviewSource
      ? [
          reviewSource === "mock"
            ? "模考"
            : reviewSource === "bank"
              ? "题库练习"
              : "全部来源",
        ]
      : []),
    ...(exam
      ? [scopeExams.data?.find((item) => item.id === exam)?.title ?? "指定模考"]
      : []),
    selectedBank?.name ?? selectedPaper?.bank ?? "全部题库",
    selectedSubject?.name || selectedPaper?.subject || "全部科目",
    ...(paperLabel ? [paperLabel] : []),
    ...(chapter
      ? [
          selectedSubject?.chapters.find((item) => item.id === chapter)?.name ??
            "不分章节",
        ]
      : []),
    ...(collection ? [savedCollectionLabels[collection as Collection]] : []),
    ...(type ? [typeLabels[type as keyof typeof typeLabels] ?? type] : []),
    ...(query ? [`搜索：${query}`] : []),
    ...(scopeFilter === "all" || correctionRound
      ? []
      : [collectionLabels[scopeFilter] ?? scopeFilter]),
  ];
  const settingsDialog = correctionRound ? (
    <CorrectionPracticeDialog
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      scope={{
        bankId: bank,
        subjectId: subject,
        chapterId: chapter,
        paperId: paper,
        type,
        q: query,
        ...(effectiveParams.get("practiceOnly") === "true"
          ? { practiceOnly: "true" }
          : {}),
        ...(reviewSource ? { reviewSource } : {}),
        ...(exam ? { examId: exam } : {}),
      }}
      scopeLabels={scopeLabels}
      initialFilter={correctionFilter}
      initialVerifiedOnly={verifiedOnly}
      initialRandom={random}
      onStart={(settings) => {
        setSettingsOpen(false);
        startPractice({
          source: "correction",
          ...(bank ? { bank } : {}),
          ...(subject ? { subject } : {}),
          ...(chapter ? { chapter } : {}),
          ...(paper ? { paper } : {}),
          ...(type ? { type } : {}),
          ...(query ? { q: query } : {}),
          ...(effectiveParams.get("practiceOnly") === "true"
            ? { practiceOnly: "true" }
            : {}),
          ...(reviewSource ? { reviewSource } : {}),
          ...(exam ? { exam } : {}),
          filter: settings.filter,
          random: String(settings.random),
          verifiedOnly: String(settings.verifiedOnly),
        });
        scrollAppToTop();
      }}
    />
  ) : (
    <RandomPracticeDialog
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      scope={{
        bankId: bank,
        subjectId: subject,
        chapterId: chapter,
        paperId: paper,
        type,
        q: query,
        filter: scopeFilter,
        ...(effectiveParams.get("practiceOnly") === "true"
          ? { practiceOnly: "true" }
          : {}),
        ...(reviewSource ? { reviewSource } : {}),
        ...(exam ? { examId: exam } : {}),
        ...(collection ? { collection } : {}),
      }}
      scopeLabels={scopeLabels}
      initialAttemptStatus={attemptStatus}
      initialVerifiedOnly={verifiedOnly}
      onStart={(settings) => {
        setSettingsOpen(false);
        const nextParams = {
          ...(bank ? { bank } : {}),
          ...(subject ? { subject } : {}),
          ...(chapter ? { chapter } : {}),
          ...(paper ? { paper } : {}),
          ...(type ? { type } : {}),
          ...(query ? { q: query } : {}),
          filter: scopeFilter,
          ...(effectiveParams.get("practiceOnly") === "true"
            ? { practiceOnly: "true" }
            : {}),
          ...(reviewSource ? { reviewSource } : {}),
          ...(exam ? { exam } : {}),
          ...(collection ? { collection, sort } : {}),
          random: "true",
          attemptStatus: settings.attemptStatus,
          verifiedOnly: String(settings.verifiedOnly),
        };
        startPractice(nextParams);
        scrollAppToTop();
      }}
    />
  );
  if (!embedded && runtime.deleted)
    return (
      <Empty
        title="这轮练习已删除"
        detail="本轮的恢复进度已移除，已提交的答案、错题和笔记仍保留。可以返回题库开始新一轮。"
        action={
          <div className="practice-empty-actions">
            <Button variant="default" onClick={() => navigate("overview")}>
              返回总览
            </Button>
            <Button variant="outline" onClick={() => navigate("library")}>
              浏览题库
            </Button>
          </div>
        }
      />
    );
  if (!embedded && runtime.error && !round)
    return <ErrorState message={runtime.error} retry={runtime.reload} />;
  if (runtime.loading || question.loading) return <Loading />;
  if (question.error)
    return <ErrorState message={question.error} retry={question.reload} />;
  if (offlinePreview && !initialId)
    return (
      <Empty
        title="联网后开始新一轮练习"
        detail="离线时可以从题库打开已缓存的题目浏览，恢复并保存练习进度需要连接服务器。"
        action={
          <Button variant="ghost" onClick={() => navigate("library")}>
            浏览题库
          </Button>
        }
      />
    );
  if (coverage && !ids.length)
    return (
      <Empty
        title={catalog.total > 0 ? "全部题目已作答" : "题库还没有题目"}
        detail={
          catalog.total > 0
            ? `当前题库 ${catalog.total.toLocaleString()} 道题均已提交过答案。可继续查看错题或待验证答案。`
            : "添加题目后，就可以开始按顺序完成题库。"
        }
        action={
          <div className="practice-empty-actions">
            <Button variant="default" onClick={() => navigate("overview")}>
              返回总览
            </Button>
            {catalog.total > 0 && (
              <Button variant="outline" onClick={() => navigate("wrong")}>
                复习错题
              </Button>
            )}
          </div>
        }
      />
    );
  if (!q || !state)
    return (
      <>
        <Empty
          title={
            correctionRound
              ? "没有符合条件的错题"
              : attemptStatus === "unattempted"
                ? "这组题目没有未作答的题了"
                : "没有符合条件的题目"
          }
          detail={
            correctionRound
              ? "调整订正范围或答案验证条件。"
              : attemptStatus === "unattempted"
                ? "可以切换为全部题目继续复习，或调整题库、科目与答案验证条件。"
                : "调整作答状态或答案验证条件，再开始一次练习。"
          }
          action={
            <div className="practice-empty-actions">
              {(random || correctionRound) && (
                <Button variant="default" onClick={() => setSettingsOpen(true)}>
                  <SlidersHorizontal size={16} />
                  调整条件
                </Button>
              )}
              <Button
                variant={random || correctionRound ? "outline" : "default"}
                onClick={() => navigate(returnRoute, returnParams)}
              >
                返回题库
              </Button>
            </div>
          }
        />
        {settingsDialog}
      </>
    );
  if (recitationActivity && !reciting && !recitationReview) {
    return recitationMode.error ? (
      <ErrorState message={recitationMode.error} retry={recitationMode.reload} />
    ) : <Loading />;
  }
  const answerShown = reciting || !!result;
  const shownSelection = result?.gradingRevision === q.revision && result
    ? mergedSelection(q, result.selected)
    : selected;
  const outcome = feedbackOutcome(result);
  const canGrade =
    q.answer.length > 0 &&
    q.answer.every((answer) =>
      q.options.some((option) => option.key === answer),
    ) &&
    (q.type === "multiple" || q.answer.length === 1) &&
    isGradeableAnswerStatus(q.answerStatus) &&
    q.type !== "short";
  const paperReference = bank !== PAST_BANK && selectedPaper && !embedded && (reciting || result?.questionId === q.id) && (
    <PaperAnswerReference question={q} paper={selectedPaper} canGrade={canGrade} />
  );
  const toggle = (key: string) => {
    if (answerShown || busy) return;
    choose(
      q.type === "multiple"
        ? selected.includes(key)
          ? selected.filter((x) => x !== key)
          : [...selected, key]
        : [key],
    );
  };
  const history = [
    ...sessionAttempts,
    ...q.history.filter(
      (item) => !sessionAttempts.some((attempt) => attempt.id === item.id),
    ),
  ];
  // Navigation context comes from the active scope, not all memberships of q.
  const currentBank = q.banks.find((membership) => membership.id === bank);
  const returnLabel = coverage
    ? "返回总览"
    : returnRoute === "wrong"
      ? "返回错题本"
      : returnRoute === "favorites"
        ? "返回收藏和笔记"
        : "返回题库";
  return (
    <>
      {!embedded && (
        <PageHeaderContent>
          <div className="practice-page-heading">
            <div className="practice-top">
              <Tooltip title={returnLabel}>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={returnLabel}
                  onClick={() =>
                    coverage
                      ? navigate("overview")
                      : navigate(returnRoute, returnParams)
                  }
                  className="practice-back"
                >
                  <ArrowLeft size={18} />

                  <span className="practice-back-label">{returnLabel}</span>
                </Button>
              </Tooltip>
              <div
                className="practice-context"
                role="group"
                aria-label="当前题库与科目"
              >
                <h1>{currentBank?.name ?? selectedPaper?.bank ?? "全部题库"}</h1>
                <div className="practice-context-topic">
                  <span>{selectedPaper?.subject || q.subject}</span>
                  {paperLabel && (
                    <span className="practice-paper-label">{paperLabel}</span>
                  )}
                  {q.chapter && (bank === PAST_BANK || !selectedPaper || selectedPaper.subjectId === q.subjectId) && (
                    <span className="practice-chapter">{q.chapter}</span>
                  )}
                </div>
              </div>
              {!single && (
                <div className="practice-position">
                  <span>当前题目</span>
                  <span
                    className="practice-count"
                    aria-label={`当前第 ${index + 1} 题，共 ${ids.length} 题`}
                  >
                    <strong>{index + 1}</strong>
                    <span className="practice-count-total">
                      {" "}
                      / {ids.length}
                    </span>
                  </span>
                </div>
              )}
              {round && (
                <RoundProgress
                  round={round}
                  studied={recitationProgress.states.size}
                  title={correctionRound ? "错题订正" : round.title}
                />
              )}
            </div>
          </div>
        </PageHeaderContent>
      )}
      {!embedded && round && (
        <RoundDetails
          round={round}
          coverage={coverage}
          celebrate={celebrating}
        />
      )}
      {!embedded && runtime.error && (
        <Alert
          severity="warning"
          action={
            <Button variant="ghost" onClick={runtime.reload} disabled={busy}>
              重新载入
            </Button>
          }
        >
          {runtime.error}
        </Alert>
      )}
      {!embedded && runtime.draftNotice && <Alert severity="info">{runtime.draftNotice}</Alert>}
      {browsing && neighbors.error && (
        <Alert
          severity="warning"
          action={
            <Button variant="ghost" onClick={neighbors.reload}>
              重试
            </Button>
          }
        >
          无法读取相邻题目：{neighbors.error}
        </Alert>
      )}
      {recitationReview && (
        <div className="recitation-mode-note">
          <BookOpen size={17} />
          <span>{recitationCorrection
            ? "背诵自测 · 这题上次答错了，提交后查看答案"
            : "背诵自测 · 请作答"}</span>
        </div>
      )}
      {reciting && (
        <div className="recitation-mode-note">
          <BookOpen size={17} />
          <span>首次背诵 · 仅记录阅读进度</span>
        </div>
      )}
      {(random || correctionRound) && !reciting && (
        <div className="random-practice-summary" aria-label="本轮练习条件">
          <span>
            {random ? (
              <Shuffle size={15} aria-hidden="true" />
            ) : (
              <List size={15} aria-hidden="true" />
            )}
            {random ? "随机" : "顺序"} ·{" "}
            {correctionRound && correctionFilter
              ? correctionFilterLabels[correctionFilter]
              : { all: "全部题目", unattempted: "未作答", attempted: "已作答" }[
                  attemptStatus
                ]}
            <span className="random-answer-scope">
              {verifiedOnly ? "仅答案已验证" : "全部答案状态"}
            </span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            disabled={busy}
          >
            <SlidersHorizontal size={14} />
            调整条件
          </Button>
        </div>
      )}
      {error && !runtime.error.startsWith(error) && (
        <Alert
          severity="error"
          onClose={() => setError("")}
          sx={{ mb: 2 }}
          action={
            staleQuestion ? (
              <Button
                variant="ghost"
                onClick={() => {
                  choose([]);
                  setResult(undefined);
                  setSessionAttempts([]);
                  submissionIdentity.current = null;
                  setError("");
                  setStaleQuestion(false);
                  started.current = Date.now();
                  question.reload();
                }}
              >
                重新载入本题
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      )}
      <div
        className="practice-layout"
        data-pending-edit={
          busy || note !== state.note || (!result && selected.length > 0) ||
          (browsing && [...browseDrafts.current].some(([key, draft]) => key !== q.id && draft.dirty)) ||
          undefined
        }
      >
        <div>
          <Panel className="question-panel">
            <div className="question-card-heading">
              <div className="question-labels">
                <QuestionAttributes question={q} />
                <QuestionBankLabels question={q} />
                <LearningLabels state={state} reading={reciting ? (round?.reviewedIndices.includes(index) ? "本轮已读" : "正在阅读") : undefined} />
                <SimulationSourceLinks
                  state={state}
                  runId={exam || undefined}
                />
                <div className="question-id-and-links">
                  <code className="question-identifier" data-question-id={q.id}>
                    {q.id}
                  </code>
                  <QuestionLinkActions
                    key={q.id}
                    id={q.id}
                    onEdit={() => setEditorOpen(true)}
                    editDisabled={offline || busy}
                  />
                </div>
              </div>
              <Tooltip title={state.favorite ? "取消收藏" : "收藏这道题"}>
                <IconButton
                  aria-label={state.favorite ? "取消收藏" : "收藏这道题"}
                  aria-pressed={state.favorite}
                  onClick={() => saveState({ favorite: !state.favorite })}
                  disabled={offline}
                >
                  <Star
                    size={21}
                    color={
                      state.favorite ? "var(--favorite)" : "var(--muted-foreground)"
                    }
                    fill={state.favorite ? "var(--favorite)" : "none"}
                  />
                </IconButton>
              </Tooltip>
            </div>
            {result && question.showingOlderRevision && (
              <Alert
                severity="warning"
                action={
                  <Button
                    variant="outline"
                    disabled={busy || offline}
                    onClick={() => void retryCurrentQuestion()}
                  >
                    用新版重新作答
                  </Button>
                }
              >
                这里显示的是上次作答用的旧版题目。重做会加载新版，原作答记录保留。
              </Alert>
            )}
            <div className="question-stem">
              <Markdown path={q.markdownPath}>{q.stem}</Markdown>
            </div>
            {q.type === "multiple" && (
              <p className="option-hint">
                {reciting ? "多项选择" : "多项选择 · 选出所有正确选项"}
              </p>
            )}
            {q.type === "short" ? (
              !reciting && (
                <label className="grid gap-2 text-sm font-medium">
                  我的解答
                  <Textarea
                    rows={5}
                    placeholder="写下你的思路与解答，提交后保留完整记录。"
                    value={selected[0] || ""}
                    onChange={(event) =>
                      choose(
                        event.target.value.trim() ? [event.target.value] : [],
                      )
                    }
                    disabled={answerShown || busy}
                  />
                </label>
              )
            ) : q.options.length > 0 ? (
              <div
                className="answer-options"
                role="group"
                aria-label="答案选项"
              >
                {q.options.map((option) => {
                  const chosen = shownSelection.includes(option.key);
                  const correct =
                    answerShown &&
                    (reciting
                      ? isGradeableAnswerStatus(q.answerStatus)
                      : result?.correct != null) &&
                    q.answer.includes(option.key);
                  const incorrect =
                    answerShown &&
                    !reciting &&
                    result?.correct != null &&
                    chosen &&
                    !correct;
                  return (
                    <Button
                      variant="ghost"
                      key={option.key}
                      className={`answer-option answer-choice ${chosen ? "chosen" : ""} ${correct ? (reciting ? "option-reference" : "option-correct") : ""} ${incorrect ? "option-incorrect" : ""}`}
                      onClick={() => toggle(option.key)}
                      disabled={answerShown || busy}
                      aria-pressed={chosen}
                    >
                      <span
                        className={`choice-letter ${q.type === "multiple" ? "multiple" : ""}`}
                      >
                        {option.key}
                      </span>
                      <Markdown path={q.markdownPath}>{option.text}</Markdown>
                      {(correct || incorrect) && (
                        <small className="choice-result">
                          {reciting ? (
                            <BookOpen aria-hidden="true" />
                          ) : correct ? (
                            <Check aria-hidden="true" />
                          ) : (
                            <X aria-hidden="true" />
                          )}
                          {reciting ? "参考答案" : correct ? "正确选项" : "错选"}
                        </small>
                      )}
                    </Button>
                  );
                })}
              </div>
            ) : (
              <Alert severity="info">
                这道题暂不支持自动选择作答。可以查看原题，并在笔记中记录你的解答。
              </Alert>
            )}
            {q.quality === "needs-review" && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                本题仍待校对，请谨慎参考。
                {!canGrade && !reciting
                  ? "本题暂不自动评分，提交后仍会保留你的答案。"
                  : ""}
                {q.issues.length > 0 && (
                  <details style={{ marginTop: 6 }}>
                    <summary>查看校对事项（{q.issues.length}）</summary>
                    <ul>
                      {q.issues.map((issue, i) => (
                        <li key={i}>{issue}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </Alert>
            )}
            {reciting && (
              <div ref={feedbackRef}>
                <RecitationAnswer question={q}>{paperReference}</RecitationAnswer>
              </div>
            )}
            {result && (
              <div
                ref={feedbackRef}
                className={`answer-feedback feedback-${outcome}`}
              >
                <div className="feedback-title">
                  {result.correct ? (
                    <CheckCheck size={21} />
                  ) : (
                    <Bookmark size={21} />
                  )}
                  <strong>
                    {result.correct === null
                      ? "已记录 · 待核对"
                      : result.correct
                        ? outcome === "corrected"
                          ? "订正完成"
                          : "回答正确"
                        : "回答错误 · 已收进错题本"}
                  </strong>
                </div>
                <p>
                  你的答案：<b>{result.selected.join("、") || "原选项未记录"}</b>
                  {result.gradingRevision === q.revision &&
                    shownSelection.join("、") !== result.selected.join("、") &&
                    `（合并后为 ${shownSelection.join("、")}）`}
                  {q.answer.length > 0 && (
                    <span>
                      {result.correct === null ? "参考答案" : "正确答案"}：
                      <b>{q.answer.join("、")}</b>
                    </span>
                  )}
                </p>
                {result.correct === null && (
                  <p className="muted">
                    此记录不计入正确率或错题。可以参考题目讲解辅助核对。
                  </p>
                )}
                {paperReference}
                {q.explanation && (
                  <>
                    <div className="explanation-label">
                      {q.answerStatus === "provisional"
                        ? "参考解析 · 答案待验证"
                        : "答案解析"}
                    </div>
                    <Markdown path={q.markdownPath}>{q.explanation}</Markdown>
                  </>
                )}
              </div>
            )}
            {import.meta.env.MODE !== "native" && state.attempts > 0 && (
              <div className="obsidian-practice-action">
                <Button
                  variant="outline"
                  onClick={() => setObsidianOpen(true)}
                  disabled={offline || busy}
                >
                  <FileText size={16} />
                  保存到 Obsidian
                </Button>
              </div>
            )}
            <QuestionSources question={q} />
          </Panel>
          {(!recitationActivity || result) && (
            <Panel
              title="作答记录"
              action={
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  {state.attempts > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={offline || busy}
                      onClick={() => void resetQuestionHistory()}
                    >
                      <RotateCcw size={14} />
                      重置记录
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setHistoryOpen(!historyOpen)}
                  >
                    {historyOpen ? "收起" : "展开"} {state.attempts} 次记录
                    <ChevronDown size={15} />
                  </Button>
                </div>
              }
            >
              <div className="first-answer">
                <History size={17} />
                {state.firstAnswer ? (
                  <span>
                    首次答案 <strong>{state.firstAnswer.join("、") || "原选项未记录"}</strong>{" "}
                    <AnswerStatus correct={state.firstCorrect} />
                    {state.corrected && (
                      <Badge variant="outline" className="feedback-corrected">
                        已完成订正
                      </Badge>
                    )}
                  </span>
                ) : (
                  <span>这道题还没有作答记录。</span>
                )}
              </div>
              <Collapse in={historyOpen}>
                <div className="attempt-history">
                  {history.map((item) => (
                    <div key={item.id}>
                      <span>
                        {formatDate(item.createdAt)}
                        <small>
                          {item.mode === "correction" ? "订正" : "练习"} ·{" "}
                          {Math.round(item.durationMs / 1000)} 秒
                        </small>
                      </span>
                      <strong>
                        {item.selected.join("、") || "原选项未记录"}
                        {item.correct !== null &&
                          !item.gradingRevision &&
                          item.answerSnapshot.length > 0 &&
                          item.answerSnapshot.join("、") !== q.answer.join("、") && (
                            <small>当次判分答案 {item.answerSnapshot.join("、")}</small>
                          )}
                      </strong>
                      <AnswerStatus correct={item.correct} />
                    </div>
                  ))}
                </div>
              </Collapse>
            </Panel>
          )}
        </div>
        {!embedded && (
          <aside className="practice-aside">
            {round && (
              <PracticeAnswerCard
                round={round}
                progress={recitationProgress}
                onJump={move}
                disabled={busy || offline}
              />
            )}
            <Panel title="题目讲解">
              <Button
                variant="default"
                onClick={() => setCodex("explain")}
                className="w-full"
              >
                <Sparkles size={16} />{cli ? "问 Codex" : "问 ChatGPT"}
              </Button>
              {cli && assistant.data?.assistantAllowed && <Button
                variant="outline"
                onClick={() => setCodex("yanki")}
                className="w-full mt-2"
              >
                制作 Yanki 卡片
              </Button>}
            </Panel>
            <Panel title="我的笔记" action={<FileText size={17} />}>
              <Textarea
                rows={3}
                aria-label="我的笔记"
                placeholder="记录解题步骤、易错点或复习要点"
                disabled={busy}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  stageDraft(selected, e.target.value);
                  setNotice("");
                }}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => saveState({ note })}
                disabled={offline}
                className="mt-3"
              >
                <Save size={14} />
                保存笔记
              </Button>
              {notice && <span className="saved-label">{notice}</span>}
            </Panel>
            <div className="practice-tip">
              <Clock size={16} />
              <p>
                {reciting
                  ? "阅读位置和已读进度独立保存，不生成作答记录。"
                  : "首次作答和后续练习分别保存。"}
              </p>
            </div>
          </aside>
        )}
      </div>
      <PracticeDock
        single={single}
        browsing={
          browsing
            ? {
                previous: !!neighbors.data?.previousId,
                next: !!neighbors.data?.nextId,
                loading: neighbors.loading || offline || !!neighbors.error,
                position: neighbors.data?.position ?? null,
                total: neighbors.data?.total ?? 0,
              }
            : undefined
        }
        navigating={navigatingQuestion}
        recitation={reciting}
        embedded={embedded}
        container={dockContainer}
        answerCard={
          !embedded &&
          round && (
            <PracticeAnswerCard
              mobile
              round={round}
              progress={recitationProgress}
              onJump={move}
              disabled={busy || offline}
            />
          )
        }
        disabled={dockDisabled}
        index={index}
        total={ids.length}
        busy={busy}
        answered={answerShown}
        selected={selected.length}
        outcome={outcome}
        canGrade={canGrade}
        correction={recitationCorrection || !!state.wrong || correctionRound}
        random={random}
        endActionLabel={
          embedded
            ? "换一道推荐"
            : reciting
              ? round?.status === "completed"
              ? "查看本轮报告"
              : round?.reviewedIndices.length === ids.length - 1 &&
                  !round.reviewedIndices.includes(index)
                ? "完成背诵"
                : "已读，继续"
            : round?.status === "completed"
                ? "查看本轮报告"
                : round &&
                    index === ids.length - 1 &&
                    ids.some(
                      (_, position) =>
                        position !== index &&
                        !round.answeredIndices.includes(position),
                    )
                  ? "回到未作答"
                  : random
                    ? "开始新一轮"
                    : undefined
        }
        offline={offline}
        onPrevious={() =>
          browsing ? moveBrowse(neighbors.data?.previousId) : move(index - 1)
        }
        onNext={() => {
          if (browsing) {
            void moveBrowse(neighbors.data?.nextId);
            return;
          }
          if (recitationActivity && round) {
            const reviewed = reciting || !!result;
            if (index < ids.length - 1) void move(index + 1, reviewed);
            else {
              const unread = ids.findIndex(
                (_, position) =>
                  position !== index &&
                  !round.reviewedIndices.includes(position),
              );
              if (round.status === "completed") showRoundReport();
              else if (unread >= 0 || reviewed) void move(unread >= 0 ? unread : index, reviewed);
              else setNotice("作答后即可完成本轮。");
            }
            return;
          }
          if (embedded) {
            onNextRecommendation?.();
            return;
          }
          if (index < ids.length - 1) move(index + 1);
          else {
            const unanswered = ids.findIndex(
              (_, position) => !round?.answeredIndices.includes(position),
            );
            if (unanswered >= 0 && unanswered !== index) void move(unanswered);
            else if (round?.status === "completed") showRoundReport();
            else if (random) startPractice(Object.fromEntries(effectiveParams));
            else setNotice("本轮只剩当前这道未作答题，提交后即可完成。");
          }
        }}
        onSubmit={submit}
        onRetry={() => void retryCurrentQuestion()}
        onExplanation={() =>
          feedbackRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          })
        }
      />
      {codex && (
        <CodexDialog
          questionId={q.id}
          kind={codex}
          close={() => setCodex(undefined)}
        />
      )}
      {obsidianOpen && (
        <ObsidianDialog
          key={q.id}
          questionId={q.id}
          close={() => setObsidianOpen(false)}
        />
      )}
      {editorOpen && (
        <QuestionEditorDialog
          key={`${q.id}:${q.revision}`}
          questionId={q.id}
          initialQuestion={q}
          attemptCount={state.attempts}
          onClose={() => setEditorOpen(false)}
          onResetOnly={(cleared) => {
            setEditorOpen(false);
            applyResetQuestion(cleared.question, cleared.deletedAttempts, false);
          }}
          onSaved={(saved) => {
            setEditorOpen(false);
            if (saved.deletedAttempts > 0) {
              applyResetQuestion(saved.question, saved.deletedAttempts, true);
              return;
            }
            setLiveEditedId(saved.question.id);
            acceptQuestion(saved.question, selected, result?.id);
            invalidateReads(true, "content");
            changed();
            if (!embedded && round && saved.regradedAttempts > 0) {
              void runtime.reload();
            }
            setEditorToast(
              saved.regradedAttempts > 0
                ? `已保存并热加载题目，已重判 ${saved.regradedAttempts} 次作答`
                : "已保存并实时热加载题目",
            );
          }}
        />
      )}
      {editorToast && (
        <Snackbar
          open
          message={editorToast}
          autoHideDuration={2600}
          onClose={() => setEditorToast("")}
        />
      )}
      {settingsDialog}
    </>
  );
}
