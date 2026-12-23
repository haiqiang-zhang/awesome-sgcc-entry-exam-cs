import { useId, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Minus,
  Save,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  Alert,
  Dialog,
  DialogActions,
  DialogTitle,
  useMediaQuery,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { PAST_BANK } from "../../shared/past-exams";
import {
  targetKey,
  type RecommendationPreferences,
  type RecommendationTarget,
  type RecommendationWeight,
} from "../../shared/recommendations";
import { PastExamMark } from "./PastExamMark";
import {
  accumulationState,
  filterScopes,
  setAccumulation,
  setFrequency,
  type ScopeBank,
} from "./recommendation-scope";
import "./RecommendationScopeDialog.css";

type Edit = (next: RecommendationPreferences) => void;
interface ScopeProps {
  banks: ScopeBank[];
  draft: RecommendationPreferences;
  edit: Edit;
  open: boolean;
  dirty: boolean;
  busy: boolean;
  error: string;
  save: () => void;
  close: () => void;
}

const frequencies = [
  [1, "正常 100%"],
  [0.5, "减少至 50%"],
  [0.25, "减少至 25%"],
  [0, "不推荐"],
] as const;
const options = frequencies.map(([value, name]) => (
  <option key={value} value={value}>
    {name}
  </option>
));

function BankActions({
  bank,
  draft,
  edit,
  busy,
}: Pick<ScopeProps, "draft" | "edit" | "busy"> & { bank: ScopeBank }) {
  const [open, setOpen] = useState(false);
  const [weight, setWeight] = useState("");
  const [recite, setRecite] = useState("");
  const apply = () => {
    let next = draft;
    if (weight)
      next = setFrequency(next, bank, Number(weight) as RecommendationWeight);
    if (recite) next = setAccumulation(next, bank, recite === "all");
    edit(next);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setWeight("");
        setRecite("");
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" disabled={busy}>
          <SlidersHorizontal />
          整库设置
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="scope-batch"
        aria-label="整库设置"
      >
        <strong>{bank.name}</strong>
        <p>
          应用到全部 {bank.subjects.length}{" "}
          个科目，包括筛选外的章节。调整的项目会覆盖原有设置。
        </p>
        <label>
          推荐频率
          <span className="rec-scope-select">
            <select value={weight} onChange={(e) => setWeight(e.target.value)}>
              <option value="">保持不变</option>
              {options}
            </select>
            <ChevronDown size={14} />
          </span>
        </label>
        <label>
          积累背诵
          <span className="rec-scope-select">
            <select value={recite} onChange={(e) => setRecite(e.target.value)}>
              <option value="">保持不变</option>
              <option value="all">全部加入</option>
              <option value="none">全部移除</option>
            </select>
            <ChevronDown size={14} />
          </span>
        </label>
        <Button
          size="sm"
          onClick={apply}
          disabled={busy || (!weight && !recite)}
        >
          应用到整库
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function RecommendationScopeDialog({
  banks,
  draft,
  edit,
  open,
  dirty,
  busy,
  error,
  close,
  save,
}: ScopeProps) {
  const mobile = useMediaQuery("(max-width: 700px)");
  const titleId = useId();
  const [bankId, setBankId] = useState("");
  const [search, setSearch] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const matches = useMemo(
    () => filterScopes(banks, draft, search, customOnly),
    [banks, draft, search, customOnly],
  );
  const current = matches.find((item) => item.bank.id === bankId) ?? matches[0];
  const bank = current?.bank;
  const subjects = current?.subjects ?? [];
  const weights = new Map(
    draft.weights.map((rule) => [targetKey(rule), rule.weight]),
  );
  const expandable = subjects.filter((s) => s.chapters.length > 0);
  const isExpanded = (s: (typeof subjects)[number]) =>
    expanded[targetKey(s.target)] ?? s.reveal;
  const allOpen = expandable.every(isExpanded);
  const clear = () => {
    setSearch("");
    setCustomOnly(false);
    setExpanded({});
  };

  const controls = (target: RecommendationTarget, name: string) => {
    const chapter = target.chapterId !== undefined;
    const own = weights.get(targetKey(target));
    const parent =
      weights.get(
        targetKey({ bankId: target.bankId, subjectId: target.subjectId }),
      ) ?? 1;
    const checked = accumulationState(draft, bank, target);
    return (
      <>
        <div
          className="rec-scope-select"
          data-changed={
            (own !== undefined && (chapter || own !== 1)) || undefined
          }
        >
          <select
            aria-label={name + "推荐频率"}
            disabled={busy}
            value={own ?? (chapter ? "" : 1)}
            onChange={(e) =>
              edit(
                setFrequency(
                  draft,
                  target,
                  e.target.value
                    ? (Number(e.target.value) as RecommendationWeight)
                    : undefined,
                ),
              )
            }
          >
            {chapter && <option value="">跟随科目 {parent * 100}%</option>}
            {options}
          </select>
          <ChevronDown size={14} />
        </div>
        <button
          type="button"
          role="checkbox"
          aria-checked={checked === "indeterminate" ? "mixed" : checked}
          aria-label={name + "加入积累背诵"}
          className="scope-check"
          disabled={busy}
          onClick={() =>
            edit(setAccumulation(draft, bank, checked !== true, target))
          }
        >
          <span>
            {checked === "indeterminate" ? (
              <Minus size={13} />
            ) : (
              checked && <Check size={13} />
            )}
          </span>
        </button>
      </>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      fullWidth
      maxWidth="md"
      fullScreen={mobile}
      aria-labelledby={titleId}
      className="recommendation-scope-dialog"
    >
      <DialogTitle component="div" className="scope-heading">
        <h2 id={titleId}>推荐与积累背诵范围</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="关闭范围设置"
          onClick={close}
          disabled={busy}
        >
          <X />
        </Button>
      </DialogTitle>
      <div className="scope-tools">
        <div className="scope-search">
          <Search size={16} />
          <input
            type="text"
            aria-label="搜索题库、科目或章节"
            placeholder="搜索题库、科目或章节"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setExpanded({});
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="清除范围搜索"
              onClick={() => {
                setSearch("");
                setExpanded({});
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <label className="scope-filter">
          <input
            type="checkbox"
            checked={customOnly}
            onChange={(e) => {
              setCustomOnly(e.target.checked);
              setExpanded({});
            }}
          />
          仅看已设置
        </label>
      </div>
      {current ? (
        <div className="scope-workspace">
          {!mobile && (
            <nav className="scope-banks" aria-label="选择题库">
              <div className="scope-bank-label">
                <span>题库</span>
                <span>科目数</span>
              </div>
              {matches.map(({ bank: item, subjects: rows }) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={bank.id === item.id}
                  onClick={() => setBankId(item.id)}
                >
                  {item.id === PAST_BANK ? (
                    <PastExamMark />
                  ) : (
                    <BookOpen size={16} />
                  )}
                  <span>{item.name}</span>
                  <small>{rows.length}</small>
                </button>
              ))}
            </nav>
          )}
          <section className="scope-detail" aria-label={bank.name}>
            <div className="scope-bank-heading">
              {mobile ? (
                <div className="rec-scope-select scope-bank-picker">
                  <select
                    aria-label="题库"
                    value={bank.id}
                    onChange={(e) => setBankId(e.target.value)}
                  >
                    {matches.map(({ bank: item, subjects: rows }) => (
                      <option key={item.id} value={item.id}>
                        {item.name}（{rows.length} 科）
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </div>
              ) : (
                <h3>
                  {bank.name}
                  <small>{bank.count.toLocaleString()} 题</small>
                </h3>
              )}
              <BankActions
                key={bank.id}
                bank={bank}
                draft={draft}
                busy={busy}
                edit={edit}
              />
            </div>
            <div className="scope-grid scope-columns">
              <div>
                <span>科目与章节</span>
                {expandable.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded((prev) => ({
                        ...prev,
                        ...Object.fromEntries(
                          expandable.map((s) => [
                            targetKey(s.target),
                            !allOpen,
                          ]),
                        ),
                      }));
                    }}
                  >
                    {allOpen ? "全部收起" : "全部展开"}
                  </button>
                )}
              </div>
              <span>推荐频率</span>
              <span>积累背诵</span>
            </div>
            <div
              className="scope-rows"
              key={JSON.stringify([bank.id, search, customOnly])}
            >
              {subjects.map((s) => {
                const { subject, target, chapters, total } = s;
                const key = targetKey(target);
                const revealed = isExpanded(s);
                const listId = titleId + "-" + bank.id + "-" + subject.id;
                return (
                  <div className="scope-subject" key={key}>
                    <div className="scope-grid scope-subject-row">
                      <button
                        type="button"
                        className="scope-toggle"
                        disabled={!chapters.length}
                        aria-expanded={chapters.length ? revealed : undefined}
                        aria-controls={revealed ? listId : undefined}
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [key]: !revealed }))
                        }
                      >
                        <ChevronRight size={16} />
                        <strong>{subject.name}</strong>
                        <small>
                          {!subject.chapters.length
                            ? `${subject.count} 题`
                            : chapters.length === total
                              ? `${total} 章`
                              : `${chapters.length}/${total} 章`}
                        </small>
                      </button>
                      {controls(target, subject.name)}
                    </div>
                    {revealed && (
                      <div className="scope-chapters" id={listId}>
                        {chapters.map((chapter) => {
                          const child = { ...target, chapterId: chapter.id };
                          return (
                            <div
                              className="scope-grid scope-chapter"
                              key={targetKey(child)}
                            >
                              <div className="scope-chapter-name">
                                {chapter.name}
                              </div>
                              {controls(
                                child,
                                subject.name + " " + chapter.name,
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className="scope-empty" role="status">
          <Search size={24} />
          <strong>
            {search
              ? "没有匹配的题库、科目或章节"
              : "还没有设置推荐频率或积累背诵范围"}
          </strong>
          <Button variant="outline" size="sm" onClick={clear}>
            清除筛选
          </Button>
        </div>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <DialogActions className="scope-actions">
        <span role="status">
          {subjects.some((s) => s.chapters.length < s.total)
            ? "科目设置适用于全部章节"
            : dirty
              ? "有未保存的更改"
              : "背诵时先看答案，再遇到同一题时作答。"}
        </span>
        <Button variant="ghost" onClick={close} disabled={busy}>
          返回设置
        </Button>
        <Button onClick={save} disabled={busy || !dirty}>
          <Save />
          {busy ? "正在保存…" : "保存设置"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
