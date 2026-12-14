import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  ToggleButton,
  ToggleButtonGroup,
  useMediaQuery,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Columns2,
  Eye,
  FileCode2,
  RotateCcw,
  Save,
  X,
} from "lucide-react";
import {
  isGradeableAnswerStatus,
  type Question,
  type QuestionDetail,
} from "../../shared/types";
import { hasVerifiedAnswer } from "../../shared/practice";
import {
  parseQuestion,
  updateMarkdownAnswer,
  updateMarkdownAnswerStatus,
  validateSingleQuestion,
  type QuestionMarkdownDocument,
  type QuestionMarkdownSaveResult,
} from "../../shared/question-markdown";
import { api } from "../api";
import { ErrorState, Loading } from "./Common";
import { Markdown } from "./Markdown";
import { QuestionAttributes, QuestionBankLabels } from "./QuestionLabels";
import "./QuestionEditor.css";

type EditorMode = "split" | "edit" | "preview";

const SECTION_ANCHORS = [
  { label: "元数据", pattern: /^---/m },
  { label: "题目", pattern: /^## 题目\s*$/m },
  { label: "选项", pattern: /^## 选项\s*$/m },
  { label: "答案", pattern: /^## 答案\s*$/m },
  { label: "解析", pattern: /^## 解析\s*$/m },
] as const;

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n/g, "\n").trimEnd() + "\n";
}

class PreviewErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { error: string }
> {
  state = { error: "" };

  static getDerivedStateFromError(error: Error) {
    return { error: error?.message || "预览渲染异常" };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: "" });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <Alert severity="warning">
          预览暂不可用：{this.state.error}（可继续编辑左侧 Markdown）
        </Alert>
      );
    }
    return this.props.children;
  }
}

export function QuestionEditorDialog({
  questionId,
  initialQuestion,
  attemptCount,
  onSaved,
  onResetOnly,
  onClose,
}: {
  questionId: string;
  initialQuestion: Question;
  attemptCount: number;
  onSaved: (result: QuestionMarkdownSaveResult) => void;
  onResetOnly: (result: {
    deletedAttempts: number;
    question: QuestionDetail;
  }) => void;
  onClose: () => void;
}) {
  const isMobile = useMediaQuery("(max-width: 760px)");
  const isNarrow = useMediaQuery("(max-width: 920px)");
  const [mode, setMode] = useState<EditorMode>("split");
  const effectiveMode: EditorMode =
    isNarrow && mode === "split" ? "edit" : mode;

  const [doc, setDoc] = useState<QuestionMarkdownDocument>();
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  const [draft, setDraft] = useState("");
  const [typingGrace, setTypingGrace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [regradeAttempts, setRegradeAttempts] = useState(false);
  const [regradeTouched, setRegradeTouched] = useState(false);
  const [resetAttempts, setResetAttempts] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastValidRef = useRef<Question>(initialQuestion);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    api
      .questionMarkdown(questionId, controller.signal)
      .then((loaded) => {
        if (!active) return;
        setDoc(loaded);
        setDraft(loaded.markdown);
        setTypingGrace(false);
        setSaveError("");
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (!el) return;
          const bodyHeading =
            /^# q-\d+/m.exec(loaded.markdown) ??
            /^## 题目/m.exec(loaded.markdown);
          if (bodyHeading && bodyHeading.index !== undefined) {
            const linesBefore = loaded.markdown
              .slice(0, bodyHeading.index)
              .split("\n").length;
            el.scrollTop = Math.max(0, (linesBefore - 1) * 22.6);
          }
        });
      })
      .catch((reason: Error) => {
        if (active && reason.name !== "AbortError") {
          setLoadError(reason.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [questionId, reloadToken]);

  const dirty = useMemo(() => {
    if (!doc) return false;
    return normalizeNewlines(draft) !== normalizeNewlines(doc.markdown);
  }, [doc, draft]);

  const analysis = useMemo(() => {
    const markdownPath = doc?.markdownPath ?? initialQuestion.markdownPath;
    if (!draft.trim()) {
      return {
        parsed: null as Question | null,
        errors: ["Markdown 内容不能为空"],
        warnings: [] as string[],
      };
    }
    try {
      const parsed = parseQuestion(draft, markdownPath);
      const { errors, warnings } = validateSingleQuestion(parsed);
      if (parsed.id !== initialQuestion.id) {
        errors.unshift(
          `题目永久编号不能从 ${initialQuestion.id} 改为 ${parsed.id}`,
        );
      }
      const optionKeys = new Set(parsed.options.map((o) => o.key));
      const invalidAnswers =
        parsed.type !== "short"
          ? parsed.answer.filter((a) => !optionKeys.has(a))
          : [];
      const answerChanged =
        JSON.stringify(parsed.answer) !== JSON.stringify(initialQuestion.answer);
      if (
        invalidAnswers.length > 0 &&
        (answerChanged || isGradeableAnswerStatus(parsed.answerStatus))
      ) {
        errors.push(`答案包含不存在的选项：${invalidAnswers.join("、")}`);
      }
      if (
        (parsed.type === "single" || parsed.type === "true-false") &&
        parsed.answer.length > 1 &&
        (answerChanged || isGradeableAnswerStatus(parsed.answerStatus))
      ) {
        errors.push("单选题或判断题最多只能设置 1 个正确答案");
      }
      return { parsed, errors, warnings };
    } catch (error) {
      return {
        parsed: null as Question | null,
        errors: [(error as Error).message],
        warnings: [] as string[],
      };
    }
  }, [draft, doc?.markdownPath, initialQuestion]);

  // Debounce showing syntax/schema errors while the user is mid-keystroke;
  // clear immediately as soon as the document becomes valid again.
  useEffect(() => {
    if (analysis.errors.length === 0) {
      setTypingGrace(false);
      return;
    }
    if (!typingGrace) return;
    const timer = window.setTimeout(() => setTypingGrace(false), 650);
    return () => window.clearTimeout(timer);
  }, [draft, analysis.errors.length, typingGrace]);

  // Never pass a partially-invalid Question into child UI components: keep the
  // last 100% validated Question mounted in the preview pane until valid again.
  const validParsed =
    analysis.parsed && analysis.errors.length === 0 ? analysis.parsed : null;
  if (validParsed) {
    lastValidRef.current = validParsed;
  }
  const previewQuestion = validParsed ?? lastValidRef.current;
  const displayedErrors = typingGrace ? [] : analysis.errors;

  const answerChanged =
    !!validParsed &&
    JSON.stringify(validParsed.answer) !==
      JSON.stringify(initialQuestion.answer);
  const statusChanged =
    !!validParsed &&
    isGradeableAnswerStatus(validParsed.answerStatus) !==
      isGradeableAnswerStatus(initialQuestion.answerStatus);
  const canRegrade =
    attemptCount > 0 &&
    !!validParsed &&
    (hasVerifiedAnswer(validParsed) ||
      !isGradeableAnswerStatus(validParsed.answerStatus));

  useEffect(() => {
    if (!regradeTouched && !resetAttempts && validParsed) {
      setRegradeAttempts(
        Boolean(canRegrade && (answerChanged || statusChanged)),
      );
    }
  }, [
    canRegrade,
    answerChanged,
    statusChanged,
    regradeTouched,
    resetAttempts,
    validParsed,
  ]);

  const handleRequestClose = () => {
    if (saving) return;
    if (
      dirty &&
      !window.confirm("当前题目有未保存的修改，确定放弃修改并关闭吗？")
    ) {
      return;
    }
    onClose();
  };

  const canSubmit =
    !!doc &&
    !saving &&
    (dirty ? analysis.errors.length === 0 : resetAttempts && attemptCount > 0);

  const handleSave = async () => {
    if (!doc) return;
    if (dirty && analysis.errors.length > 0) {
      setTypingGrace(false);
      return;
    }
    if (!canSubmit) return;
    if (
      resetAttempts &&
      attemptCount > 0 &&
      !window.confirm(
        dirty
          ? `确定保存修改并清空本题全部 ${attemptCount} 次作答记录吗？（收藏和个人笔记会保留）`
          : `确定清空本题全部 ${attemptCount} 次作答记录吗？（收藏和个人笔记会保留）`,
      )
    ) {
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      if (!dirty && resetAttempts) {
        const cleared = await api.resetQuestionAttempts(questionId);
        onResetOnly(cleared);
        return;
      }
      const saved = await api.saveQuestionMarkdown(questionId, {
        markdown: draft,
        expectedRevision: doc.revision,
        regradeAttempts:
          canRegrade && !resetAttempts ? regradeAttempts : false,
        resetAttempts: attemptCount > 0 ? resetAttempts : false,
      });
      onSaved(saved);
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const jumpToSection = (pattern: RegExp) => {
    const el = textareaRef.current;
    if (!el) return;
    const match = pattern.exec(draft);
    if (!match || match.index === undefined) return;
    const targetPos = match.index + match[0].length;
    el.focus();
    el.setSelectionRange(targetPos, targetPos);
    const beforeLines = draft.slice(0, match.index).split("\n").length;
    const lineHeight = 22.5;
    el.scrollTop = Math.max(0, (beforeLines - 2) * lineHeight);
  };

  const toggleQuickAnswer = (key: string) => {
    const activeQuestion = validParsed ?? lastValidRef.current;
    if (!activeQuestion) return;
    const current = activeQuestion.answer;
    const optionOrder = activeQuestion.options.map((o) => o.key);
    let next: string[];
    if (activeQuestion.type === "multiple") {
      next = current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key].sort(
            (a, b) => optionOrder.indexOf(a) - optionOrder.indexOf(b),
          );
    } else {
      next = current.includes(key) && current.length === 1 ? [] : [key];
    }
    setTypingGrace(false);
    setDraft((prev) => updateMarkdownAnswer(prev, next));
    setSaveError("");
  };

  const isPendingConfirmation = !isGradeableAnswerStatus(
    previewQuestion.answerStatus,
  );

  const toggleProvisionalStatus = () => {
    const activeQuestion = validParsed ?? lastValidRef.current;
    if (!activeQuestion) return;
    const currentlyPending = !isGradeableAnswerStatus(
      activeQuestion.answerStatus,
    );
    const nextStatus = currentlyPending ? "matched" : "provisional";
    setTypingGrace(false);
    setDraft((prev) => updateMarkdownAnswerStatus(prev, nextStatus));
    setSaveError("");
  };

  const lineCount = useMemo(() => draft.split("\n").length, [draft]);

  return (
    <Dialog
      open
      fullWidth
      fullScreen={isMobile}
      maxWidth="xl"
      onClose={handleRequestClose}
      aria-label={`编辑题目 ${questionId}`}
      className="question-editor-dialog"
    >
      <div
        data-pending-edit={dirty || saving || undefined}
        onKeyDown={(event) => {
          if (
            (event.metaKey || event.ctrlKey) &&
            event.key.toLowerCase() === "s"
          ) {
            event.preventDefault();
            void handleSave();
          }
        }}
        style={{ display: "contents" }}
      >
        <DialogTitle component="div" className="question-editor-header">
          <div className="question-editor-title-group">
            <div className="question-editor-title-row">
              <h2>编辑题目与答案</h2>
              <span className="question-editor-id">{questionId}</span>
              {doc && (
                <span
                  className={`question-editor-status ${
                    displayedErrors.length > 0
                      ? "is-invalid"
                      : analysis.errors.length > 0 && typingGrace
                        ? "is-typing"
                        : dirty
                          ? "is-valid"
                          : "is-clean"
                  }`}
                >
                  {displayedErrors.length > 0 ? (
                    <>
                      <AlertCircle size={13} />
                      格式待修正
                    </>
                  ) : analysis.errors.length > 0 && typingGrace ? (
                    <>正在输入…</>
                  ) : dirty ? (
                    <>
                      <CheckCircle2 size={13} />
                      格式有效 · 待保存
                    </>
                  ) : (
                    <>未修改 · 修订 {doc.revision.slice(0, 8)}</>
                  )}
                </span>
              )}
            </div>
            <div className="question-editor-submeta">
              <span className="question-editor-path">
                {doc?.markdownPath ?? initialQuestion.markdownPath}
              </span>
            </div>
          </div>

          <div className="question-editor-header-actions">
            <ToggleButtonGroup
              value={effectiveMode}
              exclusive
              size="small"
              aria-label="编辑器视图切换"
              onChange={(_e, next) => {
                if (next) {
                  setTypingGrace(false);
                  setMode(next);
                }
              }}
            >
              {!isNarrow && (
                <ToggleButton value="split">
                  <Columns2 size={14} />
                  分栏对照
                </ToggleButton>
              )}
              <ToggleButton value="edit">
                <FileCode2 size={14} />
                Markdown
              </ToggleButton>
              <ToggleButton value="preview">
                <Eye size={14} />
                实时预览
              </ToggleButton>
            </ToggleButtonGroup>

            <IconButton
              aria-label="关闭编辑器"
              onClick={handleRequestClose}
              disabled={saving}
            >
              <X size={19} />
            </IconButton>
          </div>
        </DialogTitle>

        <DialogContent className="question-editor-body">
          {loading ? (
            <div style={{ padding: 32 }}>
              <Loading />
            </div>
          ) : loadError ? (
            <div style={{ padding: 24 }}>
              <ErrorState
                message={loadError}
                retry={() => setReloadToken((n) => n + 1)}
              />
            </div>
          ) : (
            <>
              {saveError && (
                <div className="question-editor-error-banner">
                  <Alert severity="error" onClose={() => setSaveError("")}>
                    {saveError}
                  </Alert>
                </div>
              )}

              <div
                className="question-editor-workspace"
                data-mode={effectiveMode}
              >
                {effectiveMode !== "preview" && (
                  <section
                    className="question-editor-code-pane"
                    aria-label="Markdown 源码编辑区"
                  >
                    <div className="question-editor-toolbar">
                      <div className="question-editor-jump-group">
                        <span className="question-editor-toolbar-label">
                          定位：
                        </span>
                        {SECTION_ANCHORS.map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            className="question-editor-jump-chip"
                            onClick={() => jumpToSection(item.pattern)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      <div className="question-editor-toolbar-right">
                        {previewQuestion.type !== "short" &&
                          previewQuestion.options.length > 0 && (
                            <div
                              className="question-editor-quick-answers"
                              role="group"
                              aria-label="快捷切换答案"
                            >
                              <span className="question-editor-toolbar-label">
                                快捷设答案：
                              </span>
                              {previewQuestion.options.map((opt) => {
                                const active = previewQuestion.answer.includes(
                                  opt.key,
                                );
                                return (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    className="question-editor-answer-pill"
                                    aria-pressed={active}
                                    disabled={analysis.errors.length > 0}
                                    title={`切换选项 ${opt.key}`}
                                    onClick={() => toggleQuickAnswer(opt.key)}
                                  >
                                    {active && (
                                      <Check size={12} strokeWidth={2.6} />
                                    )}
                                    {opt.key}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                        <button
                          type="button"
                          className="question-editor-provisional-btn"
                          aria-pressed={isPendingConfirmation}
                          disabled={analysis.errors.length > 0}
                          title={
                            isPendingConfirmation
                              ? "移除待确认标记，恢复按标准答案自动判分"
                              : '一键写入 "answerStatus": "provisional"，作答仅记录不计入错题或正确率'
                          }
                          onClick={toggleProvisionalStatus}
                        >
                          {isPendingConfirmation ? (
                            <>
                              <Check size={12.5} strokeWidth={2.6} />
                              答案待确认（点击恢复判分）
                            </>
                          ) : (
                            <>
                              <Clock size={12.5} />
                              设为答案待确认
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <textarea
                      ref={textareaRef}
                      className="question-editor-textarea"
                      aria-label="题目 Markdown 源文件"
                      spellCheck={false}
                      value={draft}
                      disabled={saving}
                      onChange={(event) => {
                        setTypingGrace(true);
                        setDraft(event.target.value);
                        setSaveError("");
                      }}
                      onBlur={() => setTypingGrace(false)}
                      onKeyDown={(event) => {
                        if (event.key === "Tab") {
                          event.preventDefault();
                          const el = event.currentTarget;
                          const start = el.selectionStart;
                          const end = el.selectionEnd;
                          const next =
                            draft.slice(0, start) + "  " + draft.slice(end);
                          setTypingGrace(true);
                          setDraft(next);
                          requestAnimationFrame(() => {
                            el.selectionStart = el.selectionEnd = start + 2;
                          });
                        }
                      }}
                    />

                    <div className="question-editor-code-statusbar">
                      <span>
                        {lineCount} 行 · {draft.length.toLocaleString()} 字符
                      </span>
                      <span>保存后自动同步源 Markdown 与 SQLite 题库</span>
                    </div>
                  </section>
                )}

                {effectiveMode !== "edit" && (
                  <section
                    className="question-editor-preview-pane"
                    aria-label="题目实时预览"
                  >
                    {displayedErrors.length > 0 && (
                      <Alert severity="error">
                        <strong>格式待修正：</strong>
                        <div>{displayedErrors.join("；")}</div>
                      </Alert>
                    )}
                    {analysis.errors.length === 0 &&
                      analysis.warnings.length > 0 && (
                        <Alert severity="warning">
                          {analysis.warnings.join("；")}
                        </Alert>
                      )}

                    <PreviewErrorBoundary resetKey={draft}>
                      <div
                        className={`question-editor-preview-card ${
                          displayedErrors.length > 0 ? "is-stale" : ""
                        }`}
                      >
                        <div className="question-editor-preview-meta">
                          <QuestionAttributes question={previewQuestion} />
                          <QuestionBankLabels question={previewQuestion} />
                        </div>

                        <div
                          className={`question-editor-preview-answer-bar ${
                            hasVerifiedAnswer(previewQuestion)
                              ? ""
                              : "is-ungraded"
                          }`}
                        >
                          <span>
                            {isGradeableAnswerStatus(
                              previewQuestion.answerStatus,
                            )
                              ? "当前判分答案："
                              : previewQuestion.answer.length > 0
                                ? "参考答案（不计分）："
                                : "答案状态："}
                            <strong>
                              {previewQuestion.answer.length > 0
                                ? previewQuestion.answer.join("、")
                                : "未填写答案"}
                            </strong>
                          </span>
                          <span className="question-editor-preview-status-group">
                            <span>
                              状态：{previewQuestion.answerStatus ?? "matched"} ·{" "}
                              {previewQuestion.quality === "verified"
                                ? "已核验"
                                : "待复核"}
                            </span>
                            {effectiveMode === "preview" && (
                              <button
                                type="button"
                                className="question-editor-provisional-btn"
                                aria-pressed={isPendingConfirmation}
                                disabled={analysis.errors.length > 0}
                                onClick={toggleProvisionalStatus}
                              >
                                {isPendingConfirmation
                                  ? "恢复正常判分"
                                  : "设为答案待确认"}
                              </button>
                            )}
                          </span>
                        </div>

                        <div
                          className="question-stem"
                          style={{ marginBottom: 4 }}
                        >
                          <Markdown path={previewQuestion.markdownPath}>
                            {previewQuestion.stem}
                          </Markdown>
                        </div>

                        {previewQuestion.options.length > 0 && (
                          <div className="answer-options">
                            {previewQuestion.options.map((option) => {
                              const isAnswer = previewQuestion.answer.includes(
                                option.key,
                              );
                              return (
                                <div
                                  key={option.key}
                                  className={`answer-option answer-choice ${
                                    isAnswer ? "chosen option-correct" : ""
                                  }`}
                                  style={{ cursor: "default" }}
                                >
                                  <span
                                    className={`choice-letter ${
                                      previewQuestion.type === "multiple"
                                        ? "multiple"
                                        : ""
                                    }`}
                                  >
                                    {option.key}
                                  </span>
                                  <Markdown path={previewQuestion.markdownPath}>
                                    {option.text}
                                  </Markdown>
                                  {isAnswer && (
                                    <small className="choice-result">
                                      <Check aria-hidden="true" />
                                      预设答案
                                    </small>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {previewQuestion.explanation && (
                          <div className="question-editor-preview-explanation">
                            <div className="question-editor-preview-explanation-title">
                              答案解析预览
                            </div>
                            <Markdown path={previewQuestion.markdownPath}>
                              {previewQuestion.explanation}
                            </Markdown>
                          </div>
                        )}
                      </div>
                    </PreviewErrorBoundary>
                  </section>
                )}
              </div>
            </>
          )}
        </DialogContent>

        <DialogActions className="question-editor-footer">
          <div className="question-editor-footer-left">
            {canRegrade && (
              <label className="question-editor-regrade-option">
                <Checkbox
                  checked={regradeAttempts && !resetAttempts}
                  onCheckedChange={(checked) => {
                    const next = checked === true;
                    setRegradeTouched(true);
                    setRegradeAttempts(next);
                    if (next) setResetAttempts(false);
                  }}
                  disabled={saving}
                />
                <span>
                  {isPendingConfirmation
                    ? `将已有作答改为待判分并移出错题（共 ${attemptCount} 次）`
                    : `按新答案重判已有作答（共 ${attemptCount} 次）`}
                </span>
              </label>
            )}
            {attemptCount > 0 && (
              <label
                className={`question-editor-reset-option ${
                  resetAttempts ? "is-checked" : ""
                }`}
              >
                <Checkbox
                  checked={resetAttempts}
                  onCheckedChange={(checked) => {
                    const next = checked === true;
                    setResetAttempts(next);
                    if (next) setRegradeAttempts(false);
                  }}
                  disabled={saving}
                />
                <span>重置本题作答记录（共 {attemptCount} 次）</span>
              </label>
            )}
            <span className="question-editor-shortcut-hint">
              快捷键：⌘S / Ctrl+S 保存
            </span>
          </div>

          <div className="question-editor-footer-actions">
            {dirty && doc && (
              <Button
                variant="ghost"
                type="button"
                disabled={saving}
                onClick={() => {
                  setTypingGrace(false);
                  setDraft(doc.markdown);
                  setSaveError("");
                }}
              >
                <RotateCcw size={15} />
                还原修改
              </Button>
            )}
            <Button
              variant="outline"
              type="button"
              disabled={saving}
              onClick={handleRequestClose}
            >
              取消
            </Button>
            <Button
              variant={!dirty && resetAttempts ? "destructive" : "default"}
              type="button"
              disabled={!canSubmit}
              onClick={() => void handleSave()}
            >
              {saving ? (
                <CircularProgress size={15} />
              ) : !dirty && resetAttempts ? (
                <RotateCcw size={15} />
              ) : (
                <Save size={15} />
              )}
              {saving
                ? "正在处理…"
                : !dirty && resetAttempts
                  ? "重置作答记录"
                  : dirty && resetAttempts
                    ? "保存并重置作答"
                    : "保存并热加载"}
            </Button>
          </div>
        </DialogActions>
      </div>
    </Dialog>
  );
}
