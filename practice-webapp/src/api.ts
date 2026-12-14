import type { RecitationPreferences } from "../shared/recitation";
import type { WrongReviewOverview } from "../shared/wrong-review";
import type { MockExamSummary } from "../shared/mock-exams";
import type {
  LearningAnalytics,
  MockExamAnalytics,
  MockExam,
  MockExamInput,
} from "../shared/analytics";
import type { CollectionOverview } from "../shared/collections";
import type {
  PracticeRound,
  PracticeRoundStart,
  PracticeRoundCheckpoint,
  PracticeRoundDraftIdentity,
  PracticeRoundProgress,
  PracticeRoundSummary,
  PracticeRoundHistory,
} from "../shared/practice-round";
import { useCallback, useEffect, useState } from "react";
import { request } from "./http";
import {
  invalidateReads,
  onReadInvalidation,
  readingCache,
  type ReadDomain,
} from "./read-cache";
import { checkReadVersion } from "./read-version";
import { normalizePracticeStart, practiceEntry } from "./practice/entry";
import type {
  RecommendationResult,
  RecommendationChannel,
  RecommendationPreferences,
  RecommendationState,
} from "../shared/recommendations";
import type {
  ObsidianStatus,
  ObsidianNotePreview,
  ObsidianNoteResult,
} from "../shared/obsidian";
import type {
  QuestionMarkdownDocument,
  QuestionMarkdownSaveResult,
} from "../shared/question-markdown";
export { ApiError, request } from "./http";
import type {
  Catalog,
  CodexJob,
  StudyPlan,
  AssistantAction,
  AssistantStatus,
  ChatGPTCatalog,
  ChatGPTSelection,
  Question,
  QuestionDetail,
  QuestionList,
  QuestionSummaryList,
  QuestionNeighbors,
  QuestionState,
  QuestionPaperProgress,
  QuestionScopeStats,
  Settings,
  Stats,
  Attempt,
} from "../shared/types";

function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  void checkReadVersion();
  return readingCache.read(
    path,
    (sharedSignal) => request<T>(path, { signal: sharedSignal }),
    signal,
    5 * 60_000,
  );
}
function queryString(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams(
    Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([key, value]) => [key, String(value)]),
  );
  query.sort();
  return query.toString();
}

export const api = {
  studyPlan: (signal?: AbortSignal) =>
    read<StudyPlan>("/settings/study-plan", signal),
  saveStudyPlan: (plan: StudyPlan) =>
    request<StudyPlan>("/settings/study-plan", {
      method: "PUT",
      body: JSON.stringify(plan),
    }),
  assistant: (signal?: AbortSignal) =>
    request<AssistantStatus>("/codex/account", { signal }),
  assistantAction: (action: AssistantAction) =>
    request<AssistantStatus & { authorizationUrl?: string }>("/codex/account", {
      method: "POST", body: JSON.stringify(action),
      timeoutMs: action.action === "logout" ? 35_000 : undefined,
    }),
  chatGPTModels: (signal: AbortSignal) =>
    request<ChatGPTCatalog>("/codex/models", {
      cache: "no-store",
      signal,
      timeoutMs: 35_000,
    }),
  saveChatGPTModel: (account: string, selection: ChatGPTSelection) =>
    request<ChatGPTCatalog>("/codex/models", {
      method: "POST",
      body: JSON.stringify({ account, ...selection }),
      timeoutMs: 35_000,
    }),
  recitationPrompt: (id: string, viewId: string, signal?: AbortSignal) =>
    request<{ review: boolean }>(`/questions/${encodeURIComponent(id)}/recitation`, {
      method: "POST", body: JSON.stringify({ viewId }), signal,
    }),
  recitationPreferences: (signal?: AbortSignal) =>
    read<RecitationPreferences>("/recitation-preferences", signal),
  saveRecitationPreferences: (value: RecitationPreferences) =>
    request<RecitationPreferences>("/recitation-preferences", {
      method: "PUT",
      body: JSON.stringify(value),
    }),
  practiceAnalytics: (bank: string, days: string, signal?: AbortSignal) =>
    read<LearningAnalytics>(
      `/analytics?${new URLSearchParams({ bank, days, scope: "practice" })}`,
      signal,
    ),
  mockAnalytics: (days: string, signal?: AbortSignal) =>
    read<MockExamAnalytics>(
      `/analytics/mock?${new URLSearchParams({ days })}`,
      signal,
    ),
  mockExams: (signal?: AbortSignal) => read<MockExam[]>("/mock-exams", signal),
  wrongExamOptions: (signal?: AbortSignal) =>
    read<{ id: string; title: string; date: string; submittedAt?: number }[]>(
      "/wrong-questions/exams",
      signal,
    ),
  mockExamSummaries: (signal?: AbortSignal) =>
    read<MockExamSummary[]>("/mock-exams?view=summary", signal),
  mockExam: (id: string, signal?: AbortSignal) =>
    read<MockExam>(`/mock-exams/${encodeURIComponent(id)}`, signal),
  createMockExam: (id: string, exam: MockExamInput) =>
    request<MockExam>("/mock-exams", {
      method: "POST",
      body: JSON.stringify({ id, exam }),
    }),
  updateMockExam: (id: string, version: number, exam: MockExamInput, renamePaper = false) =>
    request<MockExam>(`/mock-exams/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ version, exam, renamePaper }),
    }),
  updateMockExamNote: (id: string, version: number, note: string) =>
    request<MockExam>(`/mock-exams/${encodeURIComponent(id)}/note`, {
      method: "PATCH",
      body: JSON.stringify({ version, note }),
    }),
  deleteMockExam: (id: string, version: number) =>
    request<{ deleted: true }>(`/mock-exams/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify({ version }),
    }),
  roundHistory: (
    params: {
      status: "all" | "active" | "completed";
      page: number;
      pageSize: number;
    },
    signal?: AbortSignal,
  ) =>
    request<PracticeRoundHistory>(
      `/practice/rounds/history?${new URLSearchParams({ status: params.status, page: String(params.page), pageSize: String(params.pageSize) })}`,
      { signal },
    ),
  deleteRound: (id: string) =>
    request<{ id: string; deleted: true }>(
      `/practice/rounds/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  rounds: (signal?: AbortSignal) =>
    read<PracticeRoundSummary[]>("/practice/rounds", signal),
  startRound: (input: PracticeRoundStart, signal?: AbortSignal) =>
    request<PracticeRound>("/practice/rounds", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    }),
  round: (id: string, signal?: AbortSignal) =>
    request<PracticeRound>(`/practice/rounds/${encodeURIComponent(id)}`, {
      signal,
    }),
  canonicalRoundDraft: (
    id: string,
    backup: PracticeRoundDraftIdentity,
    signal?: AbortSignal,
  ) =>
    request<PracticeRoundDraftIdentity>(
      `/practice/rounds/${encodeURIComponent(id)}/canonical-draft`,
      {
        method: "POST",
        body: JSON.stringify(backup),
        signal,
      },
    ),
  resumeRound: (id: string, signal?: AbortSignal) =>
    request<PracticeRound>(
      `/practice/rounds/${encodeURIComponent(id)}/resume`,
      { method: "POST", body: "{}", signal },
    ),
  checkpointRound: (
    id: string,
    input: PracticeRoundCheckpoint,
    keepalive = false,
  ) =>
    request<PracticeRoundProgress>(
      `/practice/rounds/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(input), keepalive },
    ),
  questionRevision: (id: string, revision: string, signal?: AbortSignal) =>
    request<{ question: Question; revision: string; importedAt: string }>(
      `/questions/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revision)}`,
      { signal },
    ),
  catalog: (signal?: AbortSignal) => read<Catalog>("/catalog", signal),
  questionPapers: (params: Record<string, string>, signal?: AbortSignal) =>
    read<QuestionPaperProgress[]>(
      `/question-papers?${queryString(params)}`,
      signal,
    ),
  questionScopeStats: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    read<QuestionScopeStats>(
      `/questions/scope-stats?${queryString(params)}`,
      signal,
    ),
  catalogCounts: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) => read<Catalog>(`/catalog?${queryString(params)}`, signal),
  wrongReviewOverview: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    read<WrongReviewOverview>(
      `/wrong-questions/overview?${queryString(params)}`,
      signal,
    ),
  collectionOverview: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) => read<CollectionOverview>(`/collections?${queryString(params)}`, signal),
  stats: (signal?: AbortSignal) => read<Stats>("/stats", signal),
  recommendation: (
    exclude: string[] = [],
    signal?: AbortSignal,
    channel: RecommendationChannel = "practice",
  ) =>
    request<RecommendationResult>(
      `/practice/recommendation?${new URLSearchParams({ channel, ...(exclude.length ? { exclude: exclude.join(",") } : {}) })}`,
      { signal, timeoutMs: 35_000 },
    ),
  refreshRecommendation: (
    exclude: string[] = [],
    signal?: AbortSignal,
    channel: RecommendationChannel = "practice",
  ) =>
    request<RecommendationResult>("/practice/recommendation", {
      method: "POST",
      body: JSON.stringify({ channel, exclude }),
      signal,
      timeoutMs: 35_000,
    }),
  recommendationState: (channel: RecommendationChannel, signal?: AbortSignal) =>
    request<RecommendationState | null>(
      `/practice/recommendation/state?${new URLSearchParams({ channel })}`,
      { signal },
    ),
  recommendationPreferences: (signal?: AbortSignal) =>
    request<RecommendationPreferences>("/recommendation-preferences", {
      signal,
    }),
  saveRecommendationPreferences: (preferences: RecommendationPreferences) =>
    request<RecommendationPreferences>("/recommendation-preferences", {
      method: "PUT",
      body: JSON.stringify(preferences),
    }),
  questionSummaries: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    request<QuestionSummaryList>(
      `/questions?${queryString({ ...params, view: "summary" })}`,
      { signal },
    ),
  // Counts are checked again immediately before starting a random round.
  questionCount: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    request<{ total: number }>(`/questions/count?${queryString(params)}`, {
      signal,
    }),
  questions: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    request<QuestionList>(
      `/questions?${new URLSearchParams(
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== "")
          .map(([k, v]) => [k, String(v)]),
      )}`,
      { signal },
    ),
  queue: (
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    request<{ ids: string[] }>(
      `/practice/queue?${new URLSearchParams(
        Object.entries(params)
          .filter(([, value]) => value !== undefined && value !== "")
          .map(([key, value]) => [key, String(value)]),
      )}`,
      { signal },
    ),
  question: (id: string, signal?: AbortSignal) =>
    request<QuestionDetail>(`/questions/${encodeURIComponent(id)}`, { signal }),
  questionMarkdown: (id: string, signal?: AbortSignal) =>
    request<QuestionMarkdownDocument>(
      `/questions/${encodeURIComponent(id)}/markdown`,
      { signal, cache: "no-store" },
    ),
  saveQuestionMarkdown: (
    id: string,
    data: {
      markdown: string;
      expectedRevision?: string;
      regradeAttempts?: boolean;
      resetAttempts?: boolean;
    },
  ) =>
    request<QuestionMarkdownSaveResult>(
      `/questions/${encodeURIComponent(id)}/markdown`,
      {
        method: "PUT",
        body: JSON.stringify(data),
      },
    ),
  resetQuestionAttempts: (id: string) =>
    request<{ deletedAttempts: number; question: QuestionDetail }>(
      `/questions/${encodeURIComponent(id)}/attempts`,
      { method: "DELETE" },
    ),
  questionNeighbors: (
    id: string,
    params: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ) =>
    request<QuestionNeighbors>(
      `/questions/${encodeURIComponent(id)}/neighbors?${queryString(params)}`,
      { signal },
    ),
  attempt: (
    id: string,
    data: {
      selected: string[];
      mode: "practice" | "correction";
      durationMs: number;
      requestId: string;
      questionRevision: string;
      roundId?: string;
    },
  ) =>
    request<{
      attempt: Attempt;
      state: QuestionState;
      round?: PracticeRoundProgress;
    }>(`/questions/${encodeURIComponent(id)}/attempts`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  state: (id: string, data: { favorite?: boolean; note?: string }) =>
    request<QuestionState>(`/questions/${encodeURIComponent(id)}/state`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  settings: (signal?: AbortSignal) =>
    request<Settings>("/settings", { signal }),
  saveSettings: (data: Settings) =>
    request<Settings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  health: (signal?: AbortSignal) =>
    request<{
      status: string;
      codexAvailable: boolean;
      assistantMode: AssistantStatus["mode"];
      local: boolean;
      assistantAllowed: boolean;
      siteLogin: "password" | "proxy" | null;
    }>("/health", { signal }),
  logoutSite: () =>
    request<{ ok: true }>("/auth/logout", { method: "POST", body: "{}" }),
  obsidianStatus: (signal?: AbortSignal) =>
    request<ObsidianStatus>("/obsidian/status", { signal, cache: "no-store" }),
  obsidianSync: () =>
    request<ObsidianStatus>("/obsidian/sync", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  obsidianPreview: (questionId: string, signal?: AbortSignal) =>
    request<ObsidianNotePreview>(
      `/obsidian/notes/${encodeURIComponent(questionId)}/preview`,
      { signal },
    ),
  obsidianSave: (questionId: string) =>
    request<ObsidianNoteResult>("/obsidian/notes", {
      method: "POST",
      body: JSON.stringify({ questionId }),
    }),
  codex: (questionId: string, message: string) =>
    request<CodexJob>("/codex/jobs", {
      method: "POST",
      body: JSON.stringify({ questionId, message }),
    }),
  job: (id: string) =>
    request<CodexJob>(`/codex/jobs/${encodeURIComponent(id)}`),
  handoff: (questionId: string, kind: "explain" | "yanki") =>
    request<{ prompt: string; command: string }>("/codex/handoff", {
      method: "POST",
      body: JSON.stringify({ questionId, kind }),
    }),
};
export function useResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  dependencies: unknown[] = [],
  options?: { domains: ReadDomain[] },
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const domains = options?.domains.join(",") ?? "";
  useEffect(
    () =>
      onReadInvalidation((domain, shouldRefresh) => {
        if (
          shouldRefresh &&
          domains &&
          (domain === "all" || domains.split(",").includes(domain))
        )
          refresh((value) => value + 1);
      }),
    [domains],
  );
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.resolve()
      .then(() => loader(controller.signal))
      .then((value) => {
        if (active) setData(value);
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
    // Every caller passes the values captured by its loader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, revision]);
  return {
    data,
    error,
    loading,
    reload: useCallback(() => {
      invalidateReads();
      refresh((value) => value + 1);
    }, []),
  };
}
export type Route =
  | "exams"
  | "overview"
  | "library"
  | "practice"
  | "wrong"
  | "favorites"
  | "analytics"
  | "settings";
export function navigate(route: Route, params: Record<string, string> = {}) {
  if (
    route === "practice" &&
    practiceEntry(new URLSearchParams(params)) === "start"
  )
    params = { ...params, start: requestId() };
  window.location.hash = `/${route}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;
}
/** Use for explicit random/sequential/correction/recitation actions, even with a starting id. */
export function startPractice(params: Record<string, string> = {}) {
  const { round: _round, start: _start, intent: _intent, ...scope } = params;
  navigate("practice", { ...normalizePracticeStart(scope), intent: "round" });
}
export function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => setHash(window.location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  return {
    route: (path || "overview") as Route,
    params: new URLSearchParams(query),
  };
}
export function plain(text: string) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[图]")
    .replace(/[#*_`>$]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function formatDate(value: string) {
  return new Date(value).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function requestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
