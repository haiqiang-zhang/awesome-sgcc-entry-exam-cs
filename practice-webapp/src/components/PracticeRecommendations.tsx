import { Button } from "@/components/ui/button";
import { bankNames } from "../../shared/question-banks";
import { SETTINGS_LABEL } from "../navigation-labels";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Alert,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  useMediaQuery,
} from "@/components/controls";
import { Bookmark, ChevronRight, ListRestart, Sparkles, X } from "lucide-react";
import type { Catalog, QuestionDetail } from "../../shared/types";
import type {
  RecommendationResult,
  RecommendationChannel,
  RecommendationScope,
  RecommendationState,
  PracticeRecommendation,
} from "../../shared/recommendations";
import { api, navigate, plain } from "../api";
import { Practice } from "../pages/lazy";
import { Loading, Panel } from "./Common";
import { PageBoundary } from "./PageBoundary";
import "./PracticeRecommendations.css";

const labels = {
  unseen: "未作答题目",
  explore: "科目覆盖",
  review: "历史错题",
};
const completedRecommendation = (
  state?: RecommendationState,
  recommendation?: PracticeRecommendation | null,
) =>
  !!state?.attempts &&
  !(
    recommendation?.reviewSource === "favorite" &&
    state.attempts <= (recommendation.history.attempts ?? 0)
  ) &&
  (state.learningStatus === "correct" || state.learningStatus === "ungraded");
const recommendationLabel = (recommendation: PracticeRecommendation) =>
  recommendation.reviewSource === "favorite"
    ? "收藏题复习"
    : labels[recommendation.kind];
const rate = (scope: RecommendationScope) =>
  scope.errorRate === null
    ? "尚无数据"
    : `${Math.round(scope.errorRate * 100)}%`;
function ErrorChart({ scopes }: { scopes: RecommendationScope[] }) {
  return (
    <section className="recommendation-chart" aria-label="首次判分错误率统计">
      <h3>首次判分错误率</h3>
      {scopes.map((scope, i) => (
        <div className="recommendation-chart-row" key={i}>
          <div>
            <span>{["本章", "本科", "全部"][i]}</span>
            <strong>{rate(scope)}</strong>
          </div>
          <div
            className={`recommendation-error-bar ${scope.errorRate === null ? "no-samples" : ""}`}
            role="img"
            aria-label={`${["本章", "本科", "全部"][i]}：${scope.graded ? `${scope.incorrect} / ${scope.graded} 道首次判分错误，错误率 ${rate(scope)}` : "尚无判分样本"}`}
          >
            <span style={{ width: `${(scope.errorRate ?? 0) * 100}%` }} />
          </div>
          <small>
            {scope.graded
              ? `错 ${scope.incorrect} / 首次判分 ${scope.graded} 道`
              : "未判分记录不计入错误率"}
          </small>
        </div>
      ))}
    </section>
  );
}
function CoverageChart({ scope }: { scope: RecommendationScope }) {
  const coverage = scope.total ? scope.attempted / scope.total : 0;
  return (
    <section className="recommendation-chart" aria-label="本章作答覆盖统计">
      <h3>本章还缺哪些练习</h3>
      <div className="recommendation-coverage-number">
        <strong>{scope.unattempted.toLocaleString()}</strong>
        <span>道未做</span>
      </div>
      <div
        className="recommendation-coverage-bar"
        role="img"
        aria-label={`本章 ${scope.total} 道，已做 ${scope.attempted} 道，未做 ${scope.unattempted} 道`}
      >
        <span style={{ width: `${coverage * 100}%` }} />
      </div>
      <div className="recommendation-chart-legend">
        <span>已做 {scope.attempted}</span>
        <span>未做 {scope.unattempted}</span>
      </div>
      <p>
        覆盖率 {Math.round(coverage * 100)}
        %。未做是覆盖缺口，不代表已答错。
      </p>
    </section>
  );
}

/** Preserve the chosen question; only empty slots react to preference changes. */
function useRecommendationSlot(
  channel: RecommendationChannel,
  preferencesRevision: number,
  learningRevision: number,
) {
  const [data, setData] = useState<RecommendationResult>();
  const current = useRef<RecommendationResult | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [stateRevision, setStateRevision] = useState(0);
  const replace = (value: RecommendationResult) => {
    current.current = value;
    setData(value);
    setError("");
  };
  useEffect(() => {
    if (current.current?.recommendation) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api
      .recommendation([], controller.signal, channel)
      .then((value) => {
        if (!controller.signal.aborted) replace(value);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError((reason as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [channel, preferencesRevision, retry]);
  const selectedId = data?.recommendation?.question.id;
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    // This endpoint only reads the held question's learning state. It never
    // generates a recommendation or calls Codex after an ordinary answer.
    void api
      .recommendationState(channel, controller.signal)
      .then((state) => {
        if (
          controller.signal.aborted ||
          !state ||
          state.questionId !== selectedId ||
          current.current?.recommendation?.question.id !== selectedId
        )
          return;
        const value = { ...current.current, currentState: state };
        current.current = value;
        setData(value);
      })
      .catch(() => {
        // Keep the held selection and its last known state when offline.
      });
    return () => controller.abort();
  }, [
    channel,
    preferencesRevision,
    learningRevision,
    selectedId,
    stateRevision,
  ]);
  return {
    data,
    loading,
    error,
    replace,
    readState: () => setStateRevision((value) => value + 1),
    reload: () => setRetry((value) => value + 1),
  };
}

/** One shared resource/dialog for both desktop sidebar and mobile drawer. */
export function usePracticeRecommendations(
  catalog: Catalog | undefined,
  preferencesRevision: number,
  learningRevision: number,
  changed: () => void,
  onOpen: () => void,
  channel: RecommendationChannel = "practice",
) {
  const resource = useRecommendationSlot(
    channel,
    preferencesRevision,
    learningRevision,
  );
  const accumulation = channel === "accumulation";
  const [active, setActive] = useState<RecommendationResult>();
  const [prepared, setPrepared] = useState<QuestionDetail>();
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [dockContainer, setDockContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const controller = useRef<AbortController | undefined>(undefined);
  const excluded = useRef<string[]>([]);
  const dialogOpen = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [active?.recommendation?.question.id]);
  const phone = useMediaQuery("(max-width:760px)");
  useEffect(() => () => controller.current?.abort(), []);
  const close = () => {
    dialogOpen.current = false;
    setActive(undefined);
    setPrepared(undefined);
    setSwitchError("");
  };
  // This dialog lives above the router, so a question link must dismiss it.
  useEffect(() => {
    if (import.meta.env.MODE !== "native" || !active) return;
    window.addEventListener("sgcc:open-question", close);
    return () => window.removeEventListener("sgcc:open-question", close);
  }, [active]);
  const next = async () => {
    if (!active?.recommendation || switching) return;
    const current = active.recommendation.question.id;
    excluded.current = [...new Set([...excluded.current, current])].slice(-20);
    const pending = new AbortController();
    controller.current = pending;
    setSwitching(true);
    setSwitchError("");
    try {
      const result = await api.refreshRecommendation(
        excluded.current,
        pending.signal,
        channel,
      );
      if (!pending.signal.aborted) {
        if (
          result.recommendation &&
          result.recommendation.question.id !== current
        ) {
          // Fetch the full question while the current card stays mounted. The
          // next card can render immediately, without a blank loading frame or
          // a second detail request after remounting Practice.
          const detail = await api.question(
            result.recommendation.question.id,
            pending.signal,
          );
          if (pending.signal.aborted) return;
          resource.replace(result);
          if (dialogOpen.current) {
            setPrepared(detail);
            setActive(result);
          }
        } else {
          if (result.recommendation?.question.id === current)
            resource.replace(result);
          setSwitchError(
            "这次未能换到其他题目，已保留当前推荐。可以稍后再试。",
          );
        }
      }
    } catch (error) {
      if (!pending.signal.aborted) setSwitchError((error as Error).message);
    } finally {
      if (!pending.signal.aborted) setSwitching(false);
    }
  };
  const recommendation = resource.data?.recommendation;
  const currentState = resource.data?.currentState;
  const outOfScope = accumulation && currentState?.inScope === false;
  const completed = completedRecommendation(currentState, recommendation);
  const wrong = currentState?.learningStatus === "wrong";
  const cardKind =
    recommendation &&
    (outOfScope
      ? "已不在积累范围"
      : completed
        ? "本题已完成"
        : wrong
          ? "历史错题"
          : recommendationLabel(recommendation));
  const cardLabel = resource.error
    ? "重新加载练习推荐"
    : accumulation
      ? resource.data?.scopeCount
        ? "查看积累推荐与推荐原因"
        : SETTINGS_LABEL
      : resource.loading
        ? "正在加载练习推荐"
        : recommendation
          ? "查看练习推荐与推荐原因"
          : "暂无练习推荐";
  const entry = (
    <Button
      variant="ghost"
      className={`recommendation-overview h-auto w-full items-stretch whitespace-normal ${accumulation ? "accumulation-overview" : "recommendation-compact"}`}
      aria-label={cardLabel}
      disabled={
        resource.loading ||
        (!resource.error &&
          !recommendation &&
          !(accumulation && !resource.data?.scopeCount))
      }
      onClick={() => {
        if (resource.error) {
          resource.reload();
          return;
        }
        if (accumulation && !resource.data?.scopeCount) {
          navigate("settings");
          return;
        }
        if (!resource.data?.recommendation) return;
        resource.readState();
        excluded.current = [];
        dialogOpen.current = true;
        setActive(resource.data);
        setSwitchError("");
        onOpen();
      }}
    >
      {!accumulation && (
        <span className="recommendation-eyebrow">
          <ListRestart size={16} aria-hidden="true" />
          <span>练习推荐</span>
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      )}
      {resource.loading ? (
        <span className="recommendation-placeholder">
          <CircularProgress size={17} />
          正在结合学习记录选题…
        </span>
      ) : resource.error ? (
        <span className="recommendation-placeholder">
          推荐暂不可用 · 点击重试
        </span>
      ) : recommendation && !accumulation ? (
        <>
          <strong className="recommendation-topic">
            {recommendation.question.subject}
            {recommendation.question.chapter && (
              <span> · {recommendation.question.chapter}</span>
            )}
          </strong>
          <span className="recommendation-summary">
            <span>{cardKind}</span>
            <span>
              {recommendation.chapter.errorRate === null ? (
                "暂无判分"
              ) : (
                <>
                  本章错误率 <b>{rate(recommendation.chapter)}</b>
                </>
              )}
            </span>
          </span>
        </>
      ) : recommendation ? (
        <>
          <span className="accumulation-context">
            <span className="recommendation-card-kind">
              {cardKind} ·{" "}
              {resource.data?.engine === "codex" ? "AI 推荐" : "直接推荐"}
            </span>
            <strong>{recommendation.question.subject}</strong>
            <span className="recommendation-card-chapter">
              {recommendation.question.chapter ?? "不分章节"}
            </span>
          </span>
          <span className="accumulation-question">
            {plain(recommendation.question.stem)}
          </span>
          <span className="accumulation-details">
            <span className="recommendation-card-metric">
              选题时本章错误率 <b>{rate(recommendation.chapter)}</b>
              <small>首次判分 {recommendation.chapter.graded} 道</small>
            </span>
            <span className="recommendation-card-remaining">
              {outOfScope
                ? "换一道推荐后应用当前积累范围"
                : completed
                  ? `已作答 ${currentState!.attempts} 次 · ${currentState!.learningStatus === "correct" ? "未曾答错" : "尚未判分"}`
                  : wrong
                    ? `此题曾答错 · 已作答 ${currentState!.attempts} 次`
                    : recommendation.kind === "review"
                      ? recommendation.reviewSource === "favorite"
                        ? "已收藏 · 本次安排复习"
                        : `此题曾错 ${recommendation.history.incorrect} 次`
                      : `本章还有 ${recommendation.chapter.unattempted} 道未做`}
            </span>
          </span>
          <span className="accumulation-footer">
            <span className="accumulation-counts">
              所选范围 · 未做 {resource.data?.unseenCount ?? 0} 道 · 复习候选{" "}
              {resource.data?.reviewCount ?? 0} 道
            </span>
            <span className="recommendation-card-action">
              {completed || outOfScope ? "查看本题并换一道推荐" : "开始背诵"}
              <ChevronRight size={14} />
            </span>
          </span>
        </>
      ) : accumulation && !resource.data?.scopeCount ? (
        <span className="accumulation-footer">
          <span className="recommendation-placeholder">尚未设置积累范围</span>
          <span className="recommendation-card-action">
            {SETTINGS_LABEL}
            <ChevronRight size={14} />
          </span>
        </span>
      ) : (
        <span className="recommendation-placeholder">
          {resource.data?.eligibleCount
            ? "当前范围暂无符合条件的推荐题目。"
            : "当前范围没有可自动判分的推荐题目。"}
        </span>
      )}
    </Button>
  );
  const card = accumulation ? (
    <section aria-label="积累背诵">
      <Panel
        title="积累背诵"
        subtitle="首次直接看答案，再遇到同一题时作答。"
        action={
          resource.data?.scopeCount !== 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("settings")}
            >
              {SETTINGS_LABEL}
            </Button>
          )
        }
      >
        {entry}
      </Panel>
    </section>
  ) : (
    entry
  );
  const chosen = active?.recommendation;
  const activeState =
    currentState?.questionId === chosen?.question.id
      ? currentState
      : active?.currentState;
  const activeCompleted = completedRecommendation(activeState, chosen);
  const activeOutOfScope = accumulation && activeState?.inScope === false;
  const activeWrong = activeState?.learningStatus === "wrong";
  const reasons = chosen && (
    <section className="recommendation-reasons">
      <p className="recommendation-snapshot">
        以下为选题时的统计，点击“换一道推荐”时更新。
      </p>
      <div className="recommendation-reasons-heading">
        <h2>
          {activeCompleted || activeOutOfScope ? "本次选题依据" : "选题依据"}
        </h2>
        <span>
          {activeOutOfScope
            ? "已不在积累范围"
            : activeCompleted
              ? "本题已完成"
              : activeWrong
                ? "历史错题"
                : recommendationLabel(chosen)}{" "}
          · {active?.engine === "codex" ? "AI 推荐" : "直接推荐"}
        </span>
      </div>
      <p className="recommendation-scope">
        {bankNames(chosen.question)} · {chosen.question.subject} ·{" "}
        {chosen.question.chapter ?? "不分章节"}
      </p>
      {chosen.codexReason && (
        <p className="recommendation-codex-reason">
          <Sparkles size={15} />
          <span>{chosen.codexReason}</span>
        </p>
      )}
      <ul>
        {chosen.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <div className="recommendation-data">
        <ErrorChart scopes={[chosen.chapter, chosen.subject, chosen.overall]} />
        <CoverageChart scope={chosen.chapter} />
      </div>
      <details className="recommendation-method">
        <summary>统计口径与推荐范围</summary>
        每题仅统计最早一次有判分的作答；重复订正不重复计入。只推荐答案已验证、可自动判分的题。样本少时同时参考科目表现和覆盖缺口，图中的错误率是历史统计，不是本题的预测概率。
      </details>
      {active?.fallbackReason && (
        <p className="recommendation-fallback">{active.fallbackReason}</p>
      )}
    </section>
  );
  const dialog = (
    <Dialog
      open={!!active}
      onClose={close}
      fullScreen={phone}
      maxWidth="md"
      fullWidth
      className={`recommendation-dialog ${accumulation ? "accumulation-dialog" : ""}`}
      aria-labelledby={`recommendation-title-${channel}`}
    >
      <DialogTitle
        id={`recommendation-title-${channel}`}
        className="recommendation-dialog-title"
      >
        <span>
          {accumulation ? <Bookmark size={20} /> : <ListRestart size={20} />}
          {accumulation ? "积累背诵" : "练习推荐"}
        </span>
        <IconButton
          aria-label={accumulation ? "关闭积累推荐" : "关闭练习推荐"}
          onClick={close}
        >
          <X size={21} />
        </IconButton>
      </DialogTitle>
      <DialogContent ref={content} className="recommendation-dialog-content">
        {chosen && catalog && (
          <>
            {!accumulation && reasons}
            {switchError && (
              <Alert severity="info" sx={{ my: 2 }}>
                {switchError}
              </Alert>
            )}
            <div
              className="recommendation-practice"
              aria-label={accumulation ? "积累背诵题目" : "推荐题作答"}
              aria-busy={switching}
            >
              {switching && (
                <div className="recommendation-switching">
                  <CircularProgress size={20} />
                  <span>正在挑选下一道题…</span>
                </div>
              )}
              <PageBoundary route={chosen.question.id}>
                <Suspense fallback={<Loading />}>
                  <Practice
                    key={chosen.question.id}
                    params={new URLSearchParams({ id: chosen.question.id })}
                    catalog={catalog}
                    changed={changed}
                    embedded
                    embeddedRecitation={accumulation}
                    initialQuestion={
                      prepared?.id === chosen.question.id ? prepared : undefined
                    }
                    dockContainer={dockContainer}
                    dockDisabled={switching}
                    onNextRecommendation={() => void next()}
                  />
                </Suspense>
              </PageBoundary>
              {activeCompleted && !activeOutOfScope && (
                <p className="recommendation-completed" role="status">
                  本题已完成。点击“换一道推荐”，继续
                  {accumulation ? "积累" : "练习"}未做题或历史错题。
                </p>
              )}
              {activeOutOfScope && (
                <p className="recommendation-completed" role="status">
                  本题已不在当前积累范围。点击“换一道推荐”，按当前范围继续积累。
                </p>
              )}
            </div>
            {accumulation && reasons}
          </>
        )}
      </DialogContent>
      <DialogActions
        ref={setDockContainer}
        disableSpacing
        className="recommendation-dialog-actions"
        aria-busy={switching}
      />
    </Dialog>
  );
  return { card, cardLabel, dialog };
}
