import { Input } from "@/components/ui/input";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Pagination,
  Switch,
  TextField,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Search, Shuffle } from "lucide-react";
import {
  COLLECTIONS,
  REVIEW_SORTS,
  collectionLabels,
  reviewStates,
  type Collection,
  type ReviewSort,
} from "../../shared/collections";
import {
  UNCHAPTERED,
  type Catalog,
  type QuestionState,
  type QuestionListItem,
} from "../../shared/types";
import { api, navigate, startPractice, useResource } from "../api";
import { listNavigation } from "../list-navigation";
import { useQuestionPages } from "../questions/useQuestionPages";
import { Empty, ErrorState, Loading, questionTypes } from "../components/Common";
import { QuestionTypeBadge } from "../components/QuestionTypeBadge";
import { CollectionQuestion } from "../collections/CollectionQuestion";
import { CollectionScopeSelector } from "../collections/CollectionScopeSelector";
import { CollectionOverview } from "../collections/CollectionOverview";
import { RandomPracticeDialog } from "../components/RandomPracticeDialog";
import { PracticeResume } from "../practice/PracticeResume";
import { usePwa } from "../pwa/PwaProvider";
import { NoteEditor } from "../collections/NoteEditor";
import "../collections/collections.css";

const sorts: Record<ReviewSort, string> = {
  review: "复习优先",
  oldest: "最久未作答",
  recent: "最近作答",
  source: "题库顺序",
};
const sortDescriptions: Record<ReviewSort, string> = {
  review: "待订正 → 未作答 → 待判分 → 其余题目；同组优先较久未作答的题目。",
  oldest: "未作答题目在前，其余按上次作答时间从早到晚排列。",
  recent: "按上次作答时间从近到远排列，未作答题目在后。",
  source: "按题库中的科目、章节和题目顺序排列。",
};
const filters = ["all", "all-wrong", ...reviewStates.map((s) => s.id)];

export function Collections({
  catalog,
  params,
  revision,
  changed,
}: {
  catalog: Catalog;
  params: URLSearchParams;
  revision: number;
  changed: () => void;
}) {
  const { offline } = usePwa();
  const paramsKey = params.toString();
  const selection = useMemo(
    () => listNavigation.restore("favorites", params),
    [paramsKey],
  );
  useEffect(() => {
    listNavigation.save("favorites", selection);
  }, [selection]);
  const collection: Collection = COLLECTIONS.includes(
    selection.get("collection") as Collection,
  )
    ? (selection.get("collection") as Collection)
    : selection.get("filter") === "favorites"
      ? "favorites"
      : "saved";
  const sort: ReviewSort = REVIEW_SORTS.includes(
    selection.get("sort") as ReviewSort,
  )
    ? (selection.get("sort") as ReviewSort)
    : "review";
  const filter = filters.includes(selection.get("filter") || "")
    ? selection.get("filter")!
    : "all";
  const bank = selection.get("bank") || "",
    subject = selection.get("subject") || "",
    chapter = selection.get("chapter") || "";
  const type = selection.get("type") || "",
    query = selection.get("q") || "";
  const requestedPage = Number(selection.get("page"));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const [search, setSearch] = useState(query);
  const currentParams = useRef(selection);
  currentParams.current = selection;
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(currentParams.current);
    next.delete("page");
    if (!next.has("collection"))
      next.set(
        "collection",
        next.get("filter") === "favorites" ? "favorites" : "saved",
      );
    Object.entries(patch).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    navigate("favorites", Object.fromEntries(next));
  };
  useEffect(() => {
    setSearch(query);
  }, [query]);
  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(() => update({ q: search }), 300);
    return () => clearTimeout(timer);
  }, [search, query]);
  const [showNotes, setShowNotes] = useState(false);
  const [randomOpen, setRandomOpen] = useState(false);
  const [editing, setEditing] = useState<QuestionListItem>();
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const [mutationError, setMutationError] = useState("");
  const scope = {
    bankId: bank,
    subjectId: subject,
    chapterId: chapter,
    type,
    q: query,
    collection,
  };
  const scopeKey = JSON.stringify(scope);
  const listingKey = JSON.stringify([scopeKey, filter, sort, page, revision]);
  const listing = useQuestionPages(
    { ...scope, filter, sort, page, pageSize: 12 },
    listingKey,
  );
  const overviewKey = JSON.stringify([scopeKey, revision]);
  const overview = useResource(
    async (signal) => ({
      key: overviewKey,
      stats: await api.collectionOverview(scope, signal),
    }),
    [overviewKey],
    { domains: ["learning", "content"] },
  );
  const overviewFresh = overview.data?.key === overviewKey;
  const overviewLoading =
    overview.loading || (!overviewFresh && !overview.error);
  // The catalog retains every scope, but its counts match the selected collection/status/search.
  const countsKey = JSON.stringify([collection, filter, type, query, revision]);
  const counts = useResource(
    async (signal) => ({
      key: countsKey,
      catalog: await api.catalogCounts(
        { collection, filter, type, q: query },
        signal,
      ),
    }),
    [countsKey],
    { domains: ["learning", "content"] },
  );
  const countCatalog =
    counts.data?.key === countsKey ? counts.data.catalog : undefined;
  const scopeCatalog = countCatalog ?? catalog;
  const selectedBank = scopeCatalog.banks.find((b) => b.id === bank);
  const subjects = selectedBank?.subjects ?? scopeCatalog.subjects;
  const selectedSubject = subjects.find((s) => s.id === subject);
  const countBank = countCatalog?.banks.find((b) => b.id === bank);
  const countSubjects = bank ? countBank?.subjects : countCatalog?.subjects;
  const countSubject = countSubjects?.find((s) => s.id === subject);
  const count = (n?: number) =>
    !countCatalog || counts.loading || counts.error ? "—" : (n ?? 0);
  const data = listing.data;
  const fresh = data?.key === listingKey && !listing.loading && !listing.error;
  // Removing the final item on a page returns to the nearest populated page.
  useEffect(() => {
    if (fresh && data && page > Math.max(1, Math.ceil(data.total / 12)))
      update({ page: String(Math.max(1, Math.ceil(data.total / 12))) });
  }, [fresh, data?.total, page]);
  const practiceParams = useMemo(
    () => ({
      ...(bank ? { bank } : {}),
      ...(subject ? { subject } : {}),
      ...(chapter ? { chapter } : {}),
      ...(type ? { type } : {}),
      ...(query ? { q: query } : {}),
      collection,
      filter,
      sort,
    }),
    [bank, subject, chapter, type, query, collection, filter, sort],
  );
  const openQuestion = useCallback(
    (id: string) =>
      navigate("practice", {
        ...practiceParams,
        id,
        browse: "favorites",
        page: String(page),
      }),
    [practiceParams, page],
  );
  const scopeLabels = [
    selectedBank?.name ?? "全部题库",
    selectedSubject?.name ?? "全部科目",
    selectedSubject?.chapters.find((c) => c.id === chapter)?.name ??
      (chapter === UNCHAPTERED ? "不分章节" : "全部章节"),
    collectionLabels[collection],
    ...(filter !== "all"
      ? [reviewStates.find((s) => s.id === filter)?.label ?? "历史错题"]
      : []),
  ];
  const refresh = () => {
    listing.reload();
    overview.reload();
    counts.reload();
  };
  const saved = (state: QuestionState) => {
    setNotice(state.note.trim() ? "笔记已保存" : "笔记已清空");
    changed();
  };
  const toggleFavorite = useCallback(
    async (q: QuestionListItem) => {
      if (pending) return;
      setPending(q.id);
      setMutationError("");
      setNotice("");
      try {
        const state = await api.state(q.id, { favorite: !q.state.favorite });
        setNotice(state.favorite ? "已收藏" : "已取消收藏，笔记和作答记录保留");
        changed();
      } catch (reason) {
        setMutationError((reason as Error).message);
      } finally {
        setPending("");
      }
    },
    [pending, changed],
  );
  const stats = overviewFresh ? overview.data?.stats : undefined;
  const startDisabled = offline || !fresh || !data?.total;
  return (
    <>
      <CollectionOverview
        stats={stats}
        loading={overviewLoading}
        error={overview.error}
        retry={overview.reload}
        collection={collection}
        filter={filter}
        startDisabled={startDisabled}
        onFilter={(value) => update({ filter: value })}
        onStart={() => startPractice(practiceParams)}
      />
      <PracticeResume revision={revision} />
      <section
        className="collection-filters filter-console"
        aria-label="题目范围"
      >
        <div className="collection-scope-selects">
          <CollectionScopeSelector
            value={collection}
            counts={stats?.collections}
            loading={overviewLoading}
            error={overview.error}
            onChange={(value) =>
              update({
                collection: value,
                ...(selection.get("filter") === "favorites"
                  ? { filter: "all" }
                  : {}),
              })
            }
          />
          <TextField
            size="small"
            select
            label="题库"
            value={bank}
            slotProps={{
              select: { displayEmpty: true },
              inputLabel: { shrink: true },
            }}
            onChange={(e) =>
              update({ bank: e.target.value, subject: "", chapter: "" })
            }
          >
            <MenuItem value="">
              全部题库 · {count(countCatalog?.total)}
            </MenuItem>
            {scopeCatalog.banks.map((b) => (
              <MenuItem key={b.id} value={b.id}>
                {b.name} ·{" "}
                {count(countCatalog?.banks.find((v) => v.id === b.id)?.count)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            select
            label="科目"
            value={subject}
            slotProps={{
              select: { displayEmpty: true },
              inputLabel: { shrink: true },
            }}
            onChange={(e) => update({ subject: e.target.value, chapter: "" })}
          >
            <MenuItem value="">
              全部科目 · {count(bank ? countBank?.count : countCatalog?.total)}
            </MenuItem>
            {subjects.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name} ·{" "}
                {count(countSubjects?.find((v) => v.id === s.id)?.count)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            select
            label="章节"
            value={chapter}
            disabled={!subject}
            slotProps={{
              select: { displayEmpty: true },
              inputLabel: { shrink: true },
            }}
            onChange={(e) => update({ chapter: e.target.value })}
          >
            <MenuItem value="">全部章节</MenuItem>
            {!!selectedSubject?.unchapteredCount && (
              <MenuItem value={UNCHAPTERED}>
                不分章节 · {count(countSubject?.unchapteredCount)}
              </MenuItem>
            )}
            {selectedSubject?.chapters.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name} ·{" "}
                {count(
                  countSubject?.chapters.find((v) => v.id === c.id)?.count,
                )}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            select
            label="题型"
            value={type}
            slotProps={{
              select: { displayEmpty: true },
              inputLabel: { shrink: true },
            }}
            onChange={(e) => update({ type: e.target.value })}
          >
            <MenuItem value="">全部题型</MenuItem>
            {questionTypes.map((value) => (
              <MenuItem key={value} value={value}>
                <QuestionTypeBadge type={value} compact />
              </MenuItem>
            ))}
          </TextField>
        </div>
        <div className="collection-search-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground" />
            <Input
              className="pl-9"
              aria-label="搜索题目或笔记"
              placeholder="搜索题干、题号或笔记内容"
              value={search}
              maxLength={500}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              listNavigation.clear("favorites");
              navigate("favorites", { collection: "saved" });
            }}
          >
            重置筛选
          </Button>
        </div>
        {counts.error && (
          <ErrorState message={counts.error} retry={counts.reload} />
        )}
      </section>
      <div className="collection-list-toolbar">
        <div>
          <strong>{fresh ? data?.total : "—"} 道题目</strong>
          <span>
            {collectionLabels[collection]} ·{" "}
            {filter === "all"
              ? "全部状态"
              : (reviewStates.find((s) => s.id === filter)?.label ??
                "历史错题")}
          </span>
        </div>
        <FormControlLabel
          label="显示笔记"
          control={
            <Switch
              size="small"
              checked={showNotes}
              onChange={(_, value) => setShowNotes(value)}
            />
          }
        />
        <TextField
          select
          size="small"
          label="排序"
          value={sort}
          onChange={(e) => update({ sort: e.target.value })}
        >
          {REVIEW_SORTS.map((s) => (
            <MenuItem key={s} value={s}>
              {sorts[s]}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="ghost"
          disabled={startDisabled}
          onClick={() => setRandomOpen(true)}
        >
          <Shuffle size={16} />
          随机复习
        </Button>
      </div>
      <p className="collection-order-note">{sortDescriptions[sort]}</p>
      <div className="collection-notice" role="status" aria-live="polite">
        {notice}
      </div>
      {mutationError && (
        <Alert severity="error" onClose={() => setMutationError("")}>
          {mutationError}
        </Alert>
      )}
      {listing.error ? (
        <ErrorState message={listing.error} retry={refresh} />
      ) : !data ? (
        <Loading />
      ) : (
        <div
          className="collection-results"
          aria-busy={!fresh && !listing.error}
        >
          {!fresh && <LinearProgress className="collection-loading" />}
          {!data.items.length ? (
            <Empty
              title="当前范围没有题目"
              detail="收藏题目或保存笔记后会出现在这里，也可以调整筛选条件。"
              action={
                <Button variant="ghost" onClick={() => navigate("library")}>
                  浏览题库
                </Button>
              }
            />
          ) : (
            <div className="collection-question-list" inert={!fresh}>
              {data.items.map((q) => (
                <CollectionQuestion
                  key={q.id}
                  question={q}
                  showNotes={showNotes}
                  pending={!!pending || offline}
                  readOnly={offline}
                  onFavorite={toggleFavorite}
                  onEdit={setEditing}
                  onReview={openQuestion}
                />
              ))}
            </div>
          )}
          {data.total > 12 && (
            <div className="pagination">
              <Pagination
                color="primary"
                shape="rounded"
                count={Math.ceil(data.total / 12)}
                page={data.page}
                disabled={!fresh}
                onChange={(_, n) => {
                  update({ page: String(n) });
                  document
                    .querySelector(".collection-list-toolbar")
                    ?.scrollIntoView({ block: "start", behavior: "instant" });
                }}
              />
            </div>
          )}
        </div>
      )}
      {editing && (
        <NoteEditor
          key={editing.id}
          question={editing}
          onClose={() => setEditing(undefined)}
          onSaved={saved}
        />
      )}
      <RandomPracticeDialog
        open={randomOpen}
        onClose={() => setRandomOpen(false)}
        scope={{ ...scope, filter }}
        scopeLabels={scopeLabels}
        onStart={({ attemptStatus, verifiedOnly }) => {
          setRandomOpen(false);
          startPractice({
            ...practiceParams,
            random: "true",
            attemptStatus,
            verifiedOnly: String(verifiedOnly),
          });
        }}
      />
    </>
  );
}
