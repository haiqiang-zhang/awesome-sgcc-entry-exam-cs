import { useEffect, useId, useMemo, useState } from "react";
import {
  Alert,
  ButtonBase,
  Checkbox,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  TextField,
  useMediaQuery,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ChevronDown, Save, Search, SlidersHorizontal, X } from "lucide-react";
import type { Catalog } from "../../shared/types";
import {
  targetKey,
  matchesTarget,
  recommendationWeight,
  type RecommendationPreferences,
  type RecommendationTarget,
  type RecommendationWeight,
} from "../../shared/recommendations";
import { api, useResource } from "../api";
import { ErrorState, Loading, Panel } from "./Common";
import "./RecommendationSettings.css";

const names = { 0: "不推荐", 1: "正常 · 100%", 0.5: "减少 · 50%", 0.25: "明显减少 · 25%" };
const emptyPreferences: RecommendationPreferences = {
  weights: [],
  accumulation: [],
};

function scopeCount(targets: RecommendationTarget[]) {
  const subjects = targets.filter(
    (target) => target.chapterId === undefined,
  ).length;
  const chapters = targets.length - subjects;
  return [subjects && `${subjects} 个科目`, chapters && `${chapters} 个章节`]
    .filter(Boolean)
    .join(" · ");
}

export function RecommendationSettings({
  catalog,
  changed,
}: {
  catalog: Catalog;
  changed?: () => void;
}) {
  const resource = useResource(api.recommendationPreferences);
  const assistant = useResource(api.health, [], { domains: ["settings"] });
  const cli = import.meta.env.MODE !== "native" && assistant.data?.assistantMode === "cli";
  const [draft, setDraft] =
    useState<RecommendationPreferences>(emptyPreferences);
  const [persisted, setPersisted] =
    useState<RecommendationPreferences>(emptyPreferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [bankFilter, setBankFilter] = useState("");
  const [search, setSearch] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const mobile = useMediaQuery("(max-width: 700px)");
  const dialogTitleId = useId();
  const engineLabelId = useId();
  const dirty = JSON.stringify(draft) !== JSON.stringify(persisted);
  useEffect(() => {
    if (resource.data) {
      setDraft(resource.data);
      setPersisted(resource.data);
    }
  }, [resource.data]);

  const reduced = draft.weights.filter((rule) => rule.weight < 1);
  const describeScopes = (targets: RecommendationTarget[]) => {
    const labels = targets.map((target) => {
      const bank = catalog.banks.find((item) => item.id === target.bankId);
      const subject = bank?.subjects.find(
        (item) => item.id === target.subjectId,
      );
      const chapter = subject?.chapters.find(
        (item) => item.id === target.chapterId,
      );
      return `${bank?.name ?? target.bankId} · ${chapter?.name ?? (target.chapterId === null ? "不分章节" : (subject?.name ?? target.subjectId))}`;
    });
    return `${labels.slice(0, 2).join("；")}${labels.length > 2 ? ` 等 ${labels.length} 项` : ""}`;
  };
  const visibleBanks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const customized = new Set([
      ...draft.weights.map(targetKey),
      ...draft.accumulation.map(targetKey),
    ]);
    return catalog.banks
      .filter((bank) => !bankFilter || bank.id === bankFilter)
      .map((bank) => ({
        ...bank,
        subjects: bank.subjects.flatMap((subject) => {
          const target = { bankId: bank.id, subjectId: subject.id };
          const subjectMatches =
            !query || subject.name.toLocaleLowerCase().includes(query);
          const ownCustomized = customized.has(targetKey(target));
          const chapters: { id: string | null; name: string; count: number }[] =
            [
              ...subject.chapters,
              ...(subject.unchapteredCount > 0
                ? [
                    {
                      id: null,
                      name: "不分章节",
                      count: subject.unchapteredCount,
                    },
                  ]
                : []),
            ];
          const matchingChapters = chapters.filter(
            (chapter) =>
              (subjectMatches ||
                chapter.name.toLocaleLowerCase().includes(query)) &&
              (!customOnly ||
                ownCustomized ||
                customized.has(
                  targetKey({ ...target, chapterId: chapter.id }),
                )),
          );
          if (
            !matchingChapters.length &&
            (!subjectMatches || (customOnly && !ownCustomized))
          )
            return [];
          return [
            {
              ...subject,
              target,
              chapters: matchingChapters,
              chapterCount: chapters.length,
              customizedChapters: chapters.filter((chapter) =>
                customized.has(targetKey({ ...target, chapterId: chapter.id })),
              ).length,
              // A chapter search opens its parent; the user can still collapse it.
              revealChapters: Boolean(query) && matchingChapters.length > 0,
            },
          ];
        }),
      }))
      .filter((bank) => bank.subjects.length > 0);
  }, [catalog, draft, bankFilter, search, customOnly]);
  const visibleSubjects = visibleBanks.reduce(
    (total, bank) => total + bank.subjects.length,
    0,
  );

  const updateWeight = (target: RecommendationTarget, value: string) => {
    setDraft((previous) => ({
      ...previous,
      weights: [
        ...previous.weights.filter(
          (rule) => targetKey(rule) !== targetKey(target),
        ),
        ...(value
          ? [{ ...target, weight: Number(value) as RecommendationWeight }]
          : []),
      ],
    }));
    setSaved(false);
  };
  const updateAccumulation = (
    target: RecommendationTarget,
    checked: boolean,
  ) => {
    setDraft((previous) => ({
      ...previous,
      accumulation: [
        ...previous.accumulation.filter((rule) =>
          target.chapterId === undefined
            ? !matchesTarget(rule, target)
            : targetKey(rule) !== targetKey(target),
        ),
        ...(checked ? [target] : []),
      ],
    }));
    setSaved(false);
  };
  const bankTargets = (id: string) =>
    (catalog.banks.find((bank) => bank.id === id)?.subjects ?? [])
      .map(({ id: subjectId }) => ({ bankId: id, subjectId }));
  const setBankAccumulation = (id: string, checked: boolean) => {
    setDraft((previous) => ({
      ...previous,
      accumulation: [
        ...previous.accumulation.filter((target) => target.bankId !== id),
        ...(checked ? bankTargets(id) : []),
      ],
    }));
    setSaved(false);
  };
  const setBankWeight = (id: string, value: string) => {
    if (!value) return;
    setDraft((previous) => ({
      ...previous,
      weights: [
        ...previous.weights.filter((target) => target.bankId !== id),
        ...(value === "1" ? [] : bankTargets(id).map((target) => ({
          ...target, weight: Number(value) as RecommendationWeight,
        }))),
      ],
    }));
    setSaved(false);
  };
  const controls = (
    target: RecommendationTarget,
    name: string,
    isChapter = false,
  ) => {
    const own = draft.weights.find(
      (rule) => targetKey(rule) === targetKey(target),
    );
    const parent = { bankId: target.bankId, subjectId: target.subjectId };
    const wholeSubject = draft.accumulation.some(
      (rule) => targetKey(rule) === targetKey(parent),
    );
    const accumulating =
      wholeSubject ||
      draft.accumulation.some((rule) => targetKey(rule) === targetKey(target));
    const inherited = recommendationWeight(parent, draft);
    return (
      <>
        <FormControl size="small" disabled={busy}>
          <Select
            displayEmpty
            inputProps={{ "aria-label": `${name}推荐频率` }}
            value={own ? String(own.weight) : isChapter ? "" : "1"}
            onChange={(event) => updateWeight(target, event.target.value)}
            renderValue={(value) =>
              value
                ? names[Number(value) as RecommendationWeight]
                : `跟随科目 · ${inherited * 100}%`
            }
          >
            {isChapter && (
              <MenuItem value="">跟随科目（{names[inherited]}）</MenuItem>
            )}
            {([1, 0.5, 0.25, 0] as const).map((weight) => (
              <MenuItem value={String(weight)} key={weight}>
                {names[weight]}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel
          className="accumulation-choice"
          label={isChapter && wholeSubject ? "随科目" : "背诵"}
          control={
            <Checkbox
              size="small"
              checked={accumulating}
              disabled={busy || (isChapter && wholeSubject)}
              slotProps={{ input: { "aria-label": `${name}加入积累背诵` } }}
              onChange={(event) =>
                updateAccumulation(target, event.target.checked)
              }
            />
          }
        />
      </>
    );
  };
  const save = async (closeAfterSave = false) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await api.saveRecommendationPreferences(draft);
      setDraft(result);
      setPersisted(result);
      setSaved(true);
      if (closeAfterSave) setOpen(false);
      changed?.();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (!busy) setOpen(false);
  };

  return (
    <Panel
      title="推荐与积累背诵"
      className="recommendation-settings"
      action={
        !resource.loading &&
        !resource.error && (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <SlidersHorizontal size={16} />
            管理范围
          </Button>
        )
      }
    >
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} retry={resource.reload} />
      ) : (
        <>
          <div className="recommendation-engine" data-pending-edit={dirty || busy || undefined}>
            <h3 id={engineLabelId}>推荐方式</h3>
            <RadioGroup
              aria-labelledby={engineLabelId}
              value={draft.engine ?? "algorithm"}
              onChange={(_, engine) => {
                setDraft((previous) => ({
                  ...previous,
                  engine: engine as "algorithm" | "codex",
                }));
                setSaved(false);
              }}
            >
              <FormControlLabel
                disabled={busy}
                value="algorithm"
                control={<Radio size="small" />}
                label={
                  <span>
                    <strong>直接推荐</strong>
                    <small>按学习记录选题。</small>
                  </span>
                }
              />
              <FormControlLabel
                disabled={busy}
                value="codex"
                control={<Radio size="small" />}
                label={
                  <span>
                    <strong>{cli ? "Codex CLI 推荐" : "ChatGPT 推荐"}</strong>
                    <small>{assistant.data?.codexAvailable
                      ? cli ? "由服务器上的 Codex 选题。" : "将候选题和章节统计发给 ChatGPT，使用你的套餐额度。"
                      : "请先在设置中连接学习助手。未连接时按学习记录选题。"}</small>
                  </span>
                }
              />
            </RadioGroup>
          </div>
          <div className="recommendation-scope-summary">
            <div>
              <span>推荐范围例外</span>
              <strong>{scopeCount(reduced) || "未设置"}</strong>
              <p>
                {reduced.length
                  ? describeScopes(reduced)
                  : "所有范围按正常频率推荐"}
              </p>
            </div>
            <div>
              <span>积累背诵范围</span>
              <strong>{scopeCount(draft.accumulation) || "未设置"}</strong>
              <p>
                {draft.accumulation.length
                  ? describeScopes(draft.accumulation)
                  : "尚未选择科目或章节"}
              </p>
            </div>
          </div>
          {error && !open && <Alert severity="error">{error}</Alert>}
          {saved && !dirty && (
            <Alert severity="success">已保存，换题后生效。</Alert>
          )}
          <div className="recommendation-settings-footer">
            <Button
              variant="default"
              onClick={() => void save()}
              disabled={busy}
            >
              <Save size={16} />

              {busy ? "正在保存…" : "保存推荐与积累背诵设置"}
            </Button>
            <span role="status">{dirty ? "有未保存的更改" : "换题后生效"}</span>
          </div>
          <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="md"
            fullScreen={mobile}
            aria-labelledby={dialogTitleId}
            className="recommendation-scope-dialog"
          >
            <DialogTitle
              id={`${dialogTitleId}-heading`}
              className="recommendation-scope-title"
            >
              <span id={dialogTitleId}>推荐与积累背诵范围</span>
              <IconButton
                aria-label="关闭范围设置"
                onClick={close}
                disabled={busy}
                size="small"
              >
                <X size={20} />
              </IconButton>
            </DialogTitle>
            <div className="recommendation-scope-tools">
              <div className="recommendation-scope-filters">
                <TextField
                  select
                  label="题库"
                  size="small"
                  value={bankFilter}
                  onChange={(event) => {
                    setBankFilter(event.target.value);
                    setExpanded({});
                  }}
                >
                  <MenuItem value="">全部题库</MenuItem>
                  {catalog.banks.map((bank) => (
                    <MenuItem key={bank.id} value={bank.id}>
                      {bank.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  size="small"
                  label="搜索科目或章节"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setExpanded({});
                  }}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <Search size={18} />
                        </InputAdornment>
                      ),
                      endAdornment: search && (
                        <InputAdornment position="end">
                          <IconButton
                            size="small"
                            aria-label="清除范围搜索"
                            onClick={() => {
                              setSearch("");
                              setExpanded({});
                            }}
                          >
                            <X size={16} />
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
              </div>
              <div className="recommendation-scope-filter-meta">
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={customOnly}
                      onChange={(event) => {
                        setCustomOnly(event.target.checked);
                        setExpanded({});
                      }}
                    />
                  }
                  label="仅看已设置"
                />
                <span>{visibleSubjects} 个科目</span>
              </div>
              <p className="recommendation-settings-help">
                推荐频率和积累背诵独立设置。首次看答案，再遇到同一题时作答。
              </p>
            </div>
            <DialogContent dividers className="recommendation-scope-content">
              <div className="recommendation-settings-head" aria-hidden="true">
                <span>科目 / 章节</span>
                <span>推荐频率</span>
                <span>积累背诵</span>
              </div>
              {visibleBanks.length ? (
                visibleBanks.map((bank) => (
                  <section
                    key={bank.id}
                    className="recommendation-settings-bank"
                  >
                    <div className="recommendation-setting-row recommendation-bank-row">
                      <h3>{bank.name}<span>整库设置</span></h3>
                      <FormControl size="small" disabled={busy}>
                        <Select
                          displayEmpty
                          inputProps={{ "aria-label": `${bank.name}整库推荐频率` }}
                          value=""
                          renderValue={() => "整库调整"}
                          onChange={(event) => setBankWeight(bank.id, event.target.value)}
                        >
                          {([1, 0.5, 0.25, 0] as const).map((weight) => (
                            <MenuItem value={String(weight)} key={weight}>{names[weight]}</MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      <FormControlLabel className="accumulation-choice" label="全库"
                        control={<Checkbox
                          size="small"
                          checked={bankTargets(bank.id).every((target) =>
                            draft.accumulation.some((rule) => targetKey(rule) === targetKey(target)),
                          )}
                          disabled={busy}
                          slotProps={{ input: { "aria-label": `${bank.name}整库加入积累背诵` } }}
                          onChange={(event) => setBankAccumulation(bank.id, event.target.checked)}
                        />}
                      />
                    </div>
                    {bank.subjects.map((subject) => {
                      const key = targetKey(subject.target);
                      const isExpanded =
                        expanded[key] ?? subject.revealChapters;
                      const contentId = `${dialogTitleId}-${bank.id}-${subject.id}`;
                      return (
                        <div
                          className="recommendation-subject"
                          key={subject.id}
                        >
                          <div className="recommendation-setting-row">
                            <ButtonBase
                              className="recommendation-subject-toggle"
                              onClick={() =>
                                setExpanded((previous) => ({
                                  ...previous,
                                  [key]: !isExpanded,
                                }))
                              }
                              disabled={!subject.chapters.length}
                              aria-label={`${isExpanded ? "收起" : "展开"}${subject.name}章节`}
                              aria-expanded={isExpanded}
                              aria-controls={contentId}
                            >
                              <span>
                                <strong>{subject.name}</strong>
                                <small>
                                  {subject.chapterCount} 个章节
                                  {subject.customizedChapters > 0 &&
                                    ` · ${subject.customizedChapters} 项单独设置`}
                                </small>
                              </span>
                              {subject.chapters.length > 0 && (
                                <ChevronDown
                                  size={18}
                                  className={isExpanded ? "is-expanded" : ""}
                                />
                              )}
                            </ButtonBase>
                            {controls(subject.target, subject.name)}
                          </div>
                          <Collapse in={isExpanded} unmountOnExit>
                            <div
                              id={contentId}
                              className="recommendation-chapters"
                            >
                              {subject.chapters.map((chapter) => (
                                <div
                                  className="recommendation-setting-row is-chapter"
                                  key={chapter.id ?? "__none__"}
                                >
                                  <span className="recommendation-chapter-name">
                                    {chapter.name}
                                  </span>
                                  {controls(
                                    {
                                      ...subject.target,
                                      chapterId: chapter.id,
                                    },
                                    chapter.name,
                                    true,
                                  )}
                                </div>
                              ))}
                            </div>
                          </Collapse>
                        </div>
                      );
                    })}
                  </section>
                ))
              ) : (
                <div className="recommendation-scope-empty">
                  <Search size={26} />
                  <strong>没有符合条件的范围</strong>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSearch("");
                      setCustomOnly(false);
                      setBankFilter("");
                      setExpanded({});
                    }}
                  >
                    清除筛选
                  </Button>
                </div>
              )}
            </DialogContent>
            {error && (
              <Alert severity="error" className="recommendation-scope-error">
                {error}
              </Alert>
            )}
            <DialogActions className="recommendation-scope-actions">
              <span role="status">
                {dirty ? (
                  <Chip label="未保存" size="small" variant="outlined" />
                ) : (
                  "换题后生效"
                )}
              </span>
              <Button variant="ghost" onClick={close} disabled={busy}>
                返回设置
              </Button>
              <Button
                variant="default"
                onClick={() => void save(true)}
                disabled={busy}
              >
                <Save size={16} />

                {busy ? "正在保存…" : "保存设置"}
              </Button>
            </DialogActions>
          </Dialog>
        </>
      )}
    </Panel>
  );
}
