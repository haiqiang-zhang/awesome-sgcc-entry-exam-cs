import { PageHeaderContent } from "../components/PageHeaderContent";
import "../practice/recitation.css";
import { PAST_BANK } from "../../shared/past-exams";
import { pastFilters } from "../questions/past-filters";
import { PaperSelect } from "../questions/PaperSelect";
import { PastExamMark } from "../components/PastExamMark";
import { ScopeSelect } from "../questions/ScopeSelect";
import { Input } from "../components/ui/input";
import { QuestionScopeSummary } from "../questions/QuestionScopeSummary";
import "../questions/library-scope.css";
import { WrongReviewOverview } from "../review/WrongReviewOverview";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  LinearProgress,
  MenuItem,
  Pagination,
  TextField,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { BookOpen, Play, Search, Shuffle } from "lucide-react";
import { UNCHAPTERED, type Catalog } from "../../shared/types";
import { api, navigate, startPractice, useResource } from "../api";
import { listNavigation } from "../list-navigation";
import { useQuestionPages } from "../questions/useQuestionPages";
import { QuestionListRow } from "../components/QuestionListRow";
import { QuestionTypeBadge } from "../components/QuestionTypeBadge";
import "../components/question-list.css";
import { PracticeResume } from "../practice/PracticeResume";
import { RandomPracticeDialog } from "../components/RandomPracticeDialog";
import { CorrectionPracticeDialog } from "../components/CorrectionPracticeDialog";
import { isCorrectionFilter } from "../../shared/wrong-review";
import {
  Empty,
  ErrorState,
  Loading,
  questionTypes,
  typeLabels,
} from "../components/Common";

export function Library({
  kind,
  catalog,
  params,
  revision,
  afterTitle,
}: {
  kind: "library" | "wrong";
  catalog: Catalog;
  params: URLSearchParams;
  revision: number;
  afterTitle?: ReactNode;
}) {
  const filterOptions =
    kind === "wrong"
      ? [
          ["wrong", "待订正"],
          ["corrected", "已订正"],
          ["correction-failed", "订正仍错"],
          ["all-wrong", "全部错题"],
        ]
      : [
          ["all", "全部题目"],
          ["unattempted", "未作答"],
          ["correct", "正确（从未答错）"],
          ["all-wrong", "错误（曾经答错）"],
          ["ungraded", "已作答 · 待判分"],
          ["answer-provisional", "答案待验证"],
        ];
  const [initial] = useState(() => {
    const restored = listNavigation.restore(kind, params);
    if (restored.get("bank") === PAST_BANK && !catalog.banks.some((b) => b.id === PAST_BANK && b.count > 0)) {
      restored.delete("bank");
      restored.delete("paper");
    }
    return restored;
  });
  const [reviewSource, setReviewSource] = useState(() => {
    if (kind !== "wrong") return "all";
    if (initial.get("exam")) return "mock";
    const source = initial.get("source");
    return source === "bank" || source === "mock" ? source : "all";
  });
  const [exam, setExam] = useState(
    kind === "wrong" ? (initial.get("exam") ?? "") : "",
  );
  const exams = useResource(
    (signal) =>
      kind === "wrong" ? api.wrongExamOptions(signal) : Promise.resolve([]),
    [kind, revision],
    { domains: ["analytics", "learning", "content"] },
  );
  const [bank, setBank] = useState(initial.get("bank") ?? "");
  const [subject, setSubject] = useState(initial.get("subject") ?? "");
  const [paper, setPaper] = useState(initial.get("paper") ?? "");
  const paperKey = JSON.stringify([bank, subject]);
  const papers = useResource(
    async (signal) => ({
      key: paperKey,
      items: await api.questionPapers(
        { bankId: bank, subjectId: subject },
        signal,
      ),
    }),
    [paperKey, revision],
    { domains: ["content", "learning", "settings", "recitation"] },
  );
  const currentPapers =
    papers.data?.key === paperKey ? papers.data.items : undefined;
  const paperOptions = currentPapers ?? [];
  const hasPapers = paperOptions.length > 0;
  const overallPaperScope = useResource(
    async (signal) =>
      hasPapers
        ? {
            key: paperKey,
            stats: await api.questionScopeStats(
              { bankId: bank, subjectId: subject },
              signal,
            ),
          }
        : undefined,
    [paperKey, hasPapers, revision],
    { domains: ["content", "learning", "settings", "recitation"] },
  );
  const selectedPaper = paperOptions.find((item) => item.id === paper);
  const past =
    bank === PAST_BANK
      ? pastFilters(
          currentPapers,
          paper,
          overallPaperScope.data?.key === paperKey
            ? overallPaperScope.data.stats.total
            : undefined,
        )
      : undefined;
  const paperLabel = paper
    ? (past?.label ?? selectedPaper?.name ?? "指定套卷")
    : "";
  const [chapter, setChapter] = useState(initial.get("chapter") ?? "");
  const [type, setType] = useState(initial.get("type") ?? "");
  const [filter, setFilter] = useState(() => {
    const legacyStatus = initial.get("status");
    const initialFilter =
      initial.get("filter") ??
      (kind === "wrong" && legacyStatus
        ? ({ pending: "wrong", reviewed: "corrected", all: "all-wrong" }[
            legacyStatus
          ] ?? "")
        : "");
    const requested =
      kind === "library" &&
      ["needs-review", "answer-conflict", "answer-missing"].includes(
        initialFilter,
      )
        ? "answer-provisional"
        : initialFilter;
    return filterOptions.some(([value]) => value === requested)
      ? requested
      : filterOptions[0][0];
  });
  const [search, setSearch] = useState(initial.get("q") ?? "");
  const [query, setQuery] = useState(initial.get("q") ?? "");
  const [page, setPage] = useState(Number(initial.get("page")) || 1);
  useEffect(() => {
    if (past && past.available !== paper) {
      setPaper(past.available);
      setPage(1);
    }
  }, [past?.available, paper]);
  const [randomOpen, setRandomOpen] = useState(false);
  const [correctionRandom, setCorrectionRandom] = useState(true);
  const bankReview =
    kind === "wrong" &&
    reviewSource === "bank" &&
    initial.get("practiceOnly") === "true";
  const practiceOnly =
    bankReview || (kind === "library" && isCorrectionFilter(filter));
  const correctionScope = kind === "wrong" || isCorrectionFilter(filter);
  const lastWrittenHash = useRef(window.location.hash);
  useEffect(() => {
    const selection = new URLSearchParams({
      bank,
      subject,
      chapter,
      paper,
      type,
      filter,
      q: query,
      page: String(page),
      ...(kind === "wrong" ? { source: reviewSource, exam } : {}),
      ...(bankReview ? { practiceOnly: "true" } : {}),
    });
    listNavigation.save(kind, selection);
    // Preserve the current scope on reload without remounting this page after
    // each filter change. An external navigation must retain its own URL.
    if (window.location.hash !== lastWrittenHash.current) return;
    for (const [key, value] of [...selection]) {
      if (!value || (key === "page" && value === "1")) selection.delete(key);
    }
    const nextHash = `#/${kind}?${selection}`;
    if (nextHash !== window.location.hash) {
      window.history.replaceState(window.history.state, "", nextHash);
      lastWrittenHash.current = nextHash;
    }
  }, [
    kind,
    bank,
    subject,
    chapter,
    paper,
    type,
    filter,
    query,
    page,
    reviewSource,
    exam,
    bankReview,
  ]);
  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, query]);
  const listingKey = JSON.stringify([
    bank,
    subject,
    chapter,
    paper,
    type,
    filter,
    query,
    page,
    revision,
    reviewSource,
    exam,
    bankReview,
  ]);
  const { data, loading, error, reload } = useQuestionPages(
    {
      bankId: bank,
      subjectId: subject,
      chapterId: chapter,
      paperId: paper,
      type,
      filter,
      q: query,
      page,
      pageSize: 20,
      ...(practiceOnly ? { practiceOnly: "true" } : {}),
      ...(kind === "wrong" ? { reviewSource, examId: exam } : {}),
    },
    listingKey,
  );
  const fresh = data?.key === listingKey && !loading && !error;
  const refreshing = loading || (!fresh && !error);
  useEffect(() => {
    if (fresh && data && page > Math.max(1, Math.ceil(data.total / 20)))
      setPage(Math.max(1, Math.ceil(data.total / 20)));
  }, [fresh, data?.total, page]);
  const reviewScope = {
    bankId: bank,
    subjectId: subject,
    chapterId: chapter,
    paperId: paper,
    type,
    q: query,
    ...(bankReview ? { practiceOnly: "true" } : {}),
    ...(kind === "wrong" ? { reviewSource, examId: exam } : {}),
  };
  const reviewKey = JSON.stringify([reviewScope, revision]);
  const review = useResource(
    async (signal) =>
      kind === "wrong"
        ? {
            key: reviewKey,
            stats: await api.wrongReviewOverview(reviewScope, signal),
          }
        : undefined,
    [kind, reviewKey],
    { domains: ["learning", "content"] },
  );
  const reviewFresh = review.data?.key === reviewKey;
  const countFilter = kind === "library" ? "all" : filter;
  const fullCatalogCounts = countFilter === "all" && !type && !query;
  const countsKey = JSON.stringify([
    countFilter,
    type,
    query,
    revision,
    reviewSource,
    exam,
    bankReview,
  ]);
  const counts = useResource(
    async (signal) => ({
      key: countsKey,
      catalog: fullCatalogCounts
        ? catalog
        : await api.catalogCounts(
            {
              filter: countFilter,
              type,
              q: query,
              ...(kind === "wrong" ? { reviewSource, examId: exam } : {}),
              ...(bankReview ? { practiceOnly: "true" } : {}),
            },
            signal,
          ),
    }),
    [countsKey, catalog],
    { domains: ["learning", "content"] },
  );
  // Keep all scopes selectable; only their displayed counts use learning filters.
  const countCatalog = fullCatalogCounts
    ? catalog
    : !counts.loading && !counts.error && counts.data?.key === countsKey
      ? counts.data.catalog
      : undefined;
  const countBank = countCatalog?.banks.find((item) => item.id === bank);
  const countSubjects = bank ? countBank?.subjects : countCatalog?.subjects;
  const countSubject = countSubjects?.find((item) => item.id === subject);
  const countLabel = (value: number | undefined) => value ?? "—";
  const scopeCatalog = countCatalog ?? catalog;
  const banks = scopeCatalog.banks.filter(
    (item) => item.id !== PAST_BANK || catalog.banks.some((b) => b.id === PAST_BANK && b.count > 0),
  );
  const selectedBank = banks.find((item) => item.id === bank);
  const subjects = selectedBank?.subjects ?? scopeCatalog.subjects;
  const subjectChoices = [
    {
      id: "",
      name: "全部科目",
      count: countLabel(bank ? countBank?.count : countCatalog?.total),
    },
    ...subjects.map((item) => ({
      id: item.id,
      name: item.name,
      count: countLabel(
        countSubjects?.find((entry) => entry.id === item.id)?.count,
      ),
    })),
  ];
  const selectedSubject = subjects.find((item) => item.id === subject);
  const chapters = selectedSubject?.chapters ?? [];
  const unchapteredCount = selectedSubject?.unchapteredCount ?? 0;
  const scopeUnchaptered = selectedSubject
    ? selectedSubject.count > 0 && chapters.length === 0
    : !!selectedBank &&
      selectedBank.subjects.every((item) => item.chapters.length === 0);

  const hideChapter = !!past && (!subject || !chapters.length);
  const canRecite = fresh && data?.recitationAvailable;

  const practiceParams = useMemo(
    () => ({
      ...(bank ? { bank } : {}),
      ...(subject ? { subject } : {}),
      ...(chapter ? { chapter } : {}),
      ...(paper ? { paper } : {}),
      ...(type ? { type } : {}),
      ...(query ? { q: query } : {}),
      filter,
      ...(practiceOnly ? { practiceOnly: "true" } : {}),
      ...(kind === "wrong" ? { reviewSource, ...(exam ? { exam } : {}) } : {}),
    }),
    [
      bank,
      subject,
      chapter,
      paper,
      type,
      query,
      filter,
      kind,
      reviewSource,
      exam,
      practiceOnly,
    ],
  );
  const openQuestion = useCallback(
    (id: string) =>
      navigate("practice", {
        id,
        ...practiceParams,
        browse: kind,
        page: String(page),
      }),
    [practiceParams, kind, page],
  );
  const randomScope: Record<string, string> = {
    ...(bank ? { bankId: bank } : {}),
    ...(subject ? { subjectId: subject } : {}),
    ...(chapter ? { chapterId: chapter } : {}),
    ...(paper ? { paperId: paper } : {}),
    ...(type ? { type } : {}),
    ...(query ? { q: query } : {}),
    filter: filter === "unattempted" ? "all" : filter,
    ...(practiceOnly ? { practiceOnly: "true" } : {}),
    ...(kind === "wrong"
      ? { reviewSource, ...(exam ? { examId: exam } : {}) }
      : {}),
  };
  const selectedExam = exams.data?.find((item) => item.id === exam);
  const sourceLabel =
    reviewSource === "mock"
      ? "模考"
      : reviewSource === "bank"
        ? "题库练习"
        : "全部来源";
  const bankLabel = selectedBank?.name ?? selectedPaper?.bank ?? "全部题库";
  const subjectLabel =
    selectedSubject?.name || selectedPaper?.subject || "全部科目";
  const randomScopeLabels = [
    ...(kind === "wrong"
      ? [sourceLabel, ...(selectedExam ? [selectedExam.title] : [])]
      : []),
    bankLabel,
    subjectLabel,
    ...(paperLabel ? [paperLabel] : []),
    ...(hideChapter
      ? []
      : [
          chapter === UNCHAPTERED || scopeUnchaptered
            ? "不分章节"
            : (chapters.find((item) => item.id === chapter)?.name ??
              "全部章节"),
        ]),
    type ? typeLabels[type as keyof typeof typeLabels] : "全部题型",
    ...(query ? [`搜索：${query}`] : []),
    ...(!correctionScope && !["all", "unattempted"].includes(filter)
      ? [filterOptions.find(([value]) => value === filter)?.[1] ?? filter]
      : []),
  ];
  const change = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };
  const selectSubject = (id: string) => {
    change(setSubject, id);
    setChapter("");
    if (!past) setPaper("");
  };
  return (
    <>
      <PageHeaderContent>
        <Button
          variant="default"
          onClick={() => {
            setCorrectionRandom(true);
            setRandomOpen(true);
          }}
        >
          {correctionScope ? <Play size={17} /> : <Shuffle size={17} />}

          {correctionScope ? "开始订正" : "随机练习"}
        </Button>
      </PageHeaderContent>
      {afterTitle}
      {kind === "wrong" && (
        <WrongReviewOverview
          stats={reviewFresh ? review.data?.stats : undefined}
          loading={review.loading || (!reviewFresh && !review.error)}
          error={review.error}
          retry={review.reload}
          filter={filter}
          onFilter={(value) => change(setFilter, value)}
        />
      )}
      <PracticeResume revision={revision} />
      <section
        className="library-query filter-console"
        aria-label="筛选题目"
        data-scope={kind}
      >
        <div
          className="library-filter-grid"
          data-past={past ? true : undefined}
          data-hide-chapter={hideChapter || undefined}
        >
          <div className="library-filter-row library-context">
            <ScopeSelect
              label="题库"
              value={bank}
              options={[
                {
                  id: "",
                  name: "全部题库",
                  count: countLabel(countCatalog?.total),
                },
                ...banks.map((item, index) => ({
                  id: item.id,
                  name: item.name,
                  icon: item.id === PAST_BANK ? <PastExamMark /> : undefined,
                  separatorBefore: banks[index - 1]?.id === PAST_BANK,
                  count: countLabel(
                    countCatalog?.banks.find((entry) => entry.id === item.id)
                      ?.count,
                  ),
                })),
              ]}
              onChange={(nextBank) => {
                setBank(nextBank);
                setPaper("");
                selectSubject("");
              }}
            />
            <ScopeSelect
              label="科目"
              value={subject}
              options={subjectChoices}
              onChange={selectSubject}
            />
            {past ? (
              <ScopeSelect
                label="年份与批次"
                value={past.available}
                options={past.options}
                disabled={!currentPapers}
                onChange={(period) => change(setPaper, period)}
              />
            ) : (
              <PaperSelect
                papers={paperOptions}
                value={paper}
                bank={bank}
                subject={subject}
                overall={
                  overallPaperScope.data?.key === paperKey
                    ? overallPaperScope.data.stats
                    : undefined
                }
                loading={papers.loading}
                onChange={(nextPaper) => {
                  setPaper(nextPaper);
                  setChapter("");
                  setPage(1);
                }}
              />
            )}
            {kind === "wrong" && (
              <>
                <TextField
                  size="small"
                  select
                  label="来源"
                  value={reviewSource}
                  onChange={(e) => {
                    setReviewSource(e.target.value);
                    setExam("");
                    setPage(1);
                  }}
                >
                  <MenuItem value="all">全部来源</MenuItem>
                  <MenuItem value="bank">题库练习</MenuItem>
                  <MenuItem value="mock">模考</MenuItem>
                </TextField>
                {reviewSource === "mock" && (
                  <TextField
                    size="small"
                    select
                    label="模考"
                    value={exam}
                    onChange={(e) => change(setExam, e.target.value)}
                    slotProps={{
                      select: { displayEmpty: true },
                      inputLabel: { shrink: true },
                    }}
                  >
                    <MenuItem value="">全部模考</MenuItem>
                    {exams.data?.map((item) => (
                      <MenuItem key={item.id} value={item.id}>
                        {item.submittedAt
                          ? new Date(item.submittedAt).toLocaleString("zh-CN", {
                              timeZone: "Asia/Shanghai",
                              hour12: false,
                            })
                          : item.date}{" "}
                        · {item.title}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </>
            )}
          </div>
          <div className="library-filter-row library-refinements">
            {!hideChapter && (
              <TextField
                size="small"
                select
                label="章节"
                slotProps={{
                  select: { displayEmpty: true },
                  inputLabel: { shrink: true },
                }}
                value={scopeUnchaptered ? "" : chapter}
                onChange={(e) => change(setChapter, e.target.value)}
                disabled={!subject || scopeUnchaptered}
              >
                <MenuItem value="">
                  {scopeUnchaptered ? "不分章节" : "全部章节（可选）"}
                </MenuItem>
                {unchapteredCount > 0 && !scopeUnchaptered && (
                  <MenuItem value={UNCHAPTERED}>
                    不分章节 ({countLabel(countSubject?.unchapteredCount)})
                  </MenuItem>
                )}
                {chapters.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.name} (
                    {countLabel(
                      countSubject?.chapters.find(
                        (value) => value.id === item.id,
                      )?.count,
                    )}
                    )
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              size="small"
              select
              label="题型"
              slotProps={{
                select: { displayEmpty: true },
                inputLabel: { shrink: true },
              }}
              value={type}
              onChange={(e) => change(setType, e.target.value)}
            >
              <MenuItem value="">全部题型</MenuItem>
              {questionTypes.map((value) => (
                <MenuItem key={value} value={value}>
                  <QuestionTypeBadge type={value} compact />
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              select
              label={kind === "wrong" ? "状态" : "列表状态"}
              value={filter}
              onChange={(e) => change(setFilter, e.target.value)}
            >
              {filterOptions.map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>

            <div className="field library-search">
              <label htmlFor="library-search" className="field-label">
                搜索
              </label>
              <div className="relative min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground" />
                <Input
                  id="library-search"
                  className="pl-9"
                  aria-label="搜索题干或编号"
                  placeholder="搜索题干或编号…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
        {kind === "library" && filter !== "all" && (
          <p className="library-filter-note">
            列表状态仅筛选题目，成绩仍按整个范围统计。
          </p>
        )}
      </section>
      {papers.error && (
        <ErrorState message={papers.error} retry={papers.reload} />
      )}
      {kind === "library" && (
        <QuestionScopeSummary
          scope={{
            bankId: bank,
            subjectId: subject,
            paperId: paper,
            chapterId: chapter,
            type,
            q: query,
          }}
          revision={revision}
          label={[
            bankLabel,
            subjectLabel,
            paperLabel,
            chapters.find((item) => item.id === chapter)?.name,
            chapter === UNCHAPTERED ? "不分章节" : undefined,
            type ? typeLabels[type as keyof typeof typeLabels] : undefined,
            query ? `搜索：${query}` : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      )}
      {!past && scopeUnchaptered && (
        <div className="chapter-scope-note">
          {selectedSubject ? "本科目不分章节" : "本题库不分章节"}
          ，可以直接开始练习。
        </div>
      )}
      {kind === "wrong" && exams.error && (
        <ErrorState message={exams.error} retry={exams.reload} />
      )}
      {!fullCatalogCounts && counts.error && (
        <ErrorState message={counts.error} retry={counts.reload} />
      )}
      <div className="result-heading">
        <span>
          共 <strong>{fresh ? data?.total : "—"}</strong> 道题目
        </span>
        <div className="recitation-actions">
          {canRecite && (
            <Button
              size="sm"
              variant="outline"
              disabled={!fresh || !data?.total}
              title="背诵当前筛选中已加入积累背诵的题目"
              onClick={() =>
                startPractice({
                  ...practiceParams,
                  activity: "recitation",
                  continueRecitation: "true",
                })
              }
            >
              <BookOpen size={15} />
              积累背诵
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={!fresh || !data?.total}
            onClick={() => {
              if (correctionScope) {
                setCorrectionRandom(false);
                setRandomOpen(true);
              } else startPractice(practiceParams);
            }}
          >
            <Play size={13} />

            {correctionScope ? "顺序订正" : "顺序练习"}
          </Button>
        </div>
        <span>
          {kind === "wrong"
            ? "保留首次作答 · 支持反复订正"
            : "每道题都有独立编号和学习记录"}
        </span>
      </div>
      <div className="library-results" aria-busy={refreshing}>
        {error && <ErrorState message={error} retry={reload} />}
        {!data ? (
          !error && <Loading />
        ) : (
          <>
            {refreshing && <LinearProgress className="library-loading" />}
            <div inert={!fresh}>
              {!data.items.length ? (
                <Empty
                  title={
                    kind === "wrong"
                      ? "当前没有这类错题"
                      : "没有找到符合条件的题目"
                  }
                  detail={
                    kind === "wrong"
                      ? "换个筛选条件，或开始一次新的练习。"
                      : past
                        ? "调整年份、批次、科目或搜索关键词再试试。"
                        : "调整套卷、科目或搜索关键词再试试。"
                  }
                />
              ) : (
                <ul className="question-list">
                  {data.items.map((question, index) => (
                    <QuestionListRow
                      key={question.id}
                      question={question}
                      index={(data.page - 1) * data.pageSize + index + 1}
                      showSources={kind === "wrong"}
                      runId={exam}
                      onOpen={openQuestion}
                    />
                  ))}
                </ul>
              )}
            </div>
            {data.total > 20 && (
              <div className="pagination">
                <Pagination
                  count={Math.ceil(data.total / 20)}
                  page={data.page}
                  disabled={!fresh}
                  onChange={(_, value) => {
                    setPage(value);
                    document
                      .querySelector(".result-heading")
                      ?.scrollIntoView({ block: "start", behavior: "instant" });
                  }}
                  color="primary"
                  shape="rounded"
                />
              </div>
            )}
          </>
        )}
      </div>
      {correctionScope ? (
        <CorrectionPracticeDialog
          open={randomOpen}
          onClose={() => setRandomOpen(false)}
          scope={randomScope}
          scopeLabels={randomScopeLabels}
          initialFilter={isCorrectionFilter(filter) ? filter : "wrong"}
          initialRandom={correctionRandom}
          onStart={({ filter: correctionFilter, verifiedOnly, random }) => {
            setRandomOpen(false);
            startPractice({
              ...practiceParams,
              source: "correction",
              filter: correctionFilter,
              random: String(random),
              verifiedOnly: String(verifiedOnly),
            });
          }}
        />
      ) : (
        <RandomPracticeDialog
          open={randomOpen}
          onClose={() => setRandomOpen(false)}
          scope={randomScope}
          scopeLabels={randomScopeLabels}
          initialAttemptStatus={
            filter === "unattempted" ? "unattempted" : undefined
          }
          initialVerifiedOnly={
            filter === "answer-provisional" ? false : undefined
          }
          onStart={({ attemptStatus, verifiedOnly }) => {
            setRandomOpen(false);
            startPractice({
              ...practiceParams,
              filter: randomScope.filter,
              random: "true",
              attemptStatus,
              verifiedOnly: String(verifiedOnly),
            });
          }}
        />
      )}
    </>
  );
}
