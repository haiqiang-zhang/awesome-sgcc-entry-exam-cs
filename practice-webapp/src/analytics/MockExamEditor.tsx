import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Tab,
  Tabs,
  TextField,
} from "@/components/controls";
import { Plus, Trash2, X } from "lucide-react";
import type { Catalog } from "../../shared/types";
import type {
  MockExam,
  MockExamInput,
  MockWrong,
} from "../../shared/analytics";
import { api, request } from "../api";
import type { ExamPaperSummary } from "../../shared/simulation";
type SubjectDraft = {
  subjectId: string;
  subjectName?: string;
  accuracy: string;
  correctCount: string;
  totalCount: string;
};
export function MockExamEditor({
  exam,
  catalog,
  paper,
  onClose,
  onSaved,
}: {
  exam?: MockExam;
  catalog: Catalog;
  paper?: ExamPaperSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [id] = useState(() => exam?.id ?? crypto.randomUUID());
  const [paperId, setPaperId] = useState(exam?.paperId ?? paper?.id ?? "");
  const [paperChoices, setPaperChoices] = useState<ExamPaperSummary[]>(paper ? [paper] : []);
  const [paperChoiceError, setPaperChoiceError] = useState(false);
  const fixedPaper = Boolean(exam?.simulationSessionId && exam.paperId) || !!paper;
  useEffect(() => {
    if (fixedPaper) return;
    const controller = new AbortController();
    request<ExamPaperSummary[]>("/simulations/papers", { signal: controller.signal })
      .then(setPaperChoices)
      .catch(() => { if (!controller.signal.aborted) setPaperChoiceError(true); });
    return () => controller.abort();
  }, [fixedPaper]);
  const [tab, setTab] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false);
  const [title, setTitle] = useState(exam?.title ?? paper?.title ?? ""),
    [platform, setPlatform] = useState(exam?.platform ?? "");
  const [date, setDate] = useState(
    exam?.date ??
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(
        new Date(),
      ),
  );
  const [score, setScore] = useState(exam ? String(exam.score) : ""),
    [maxScore, setMaxScore] = useState(String(exam?.maxScore ?? paper?.maxScore ?? 100));
  const [sourceUrl, setSourceUrl] = useState(exam?.source?.url ?? "");
  const [note, setNote] = useState(exam?.note ?? "");
  const [subjects, setSubjects] = useState<SubjectDraft[]>(
    exam?.subjects.map((s) => ({
      subjectId: s.subjectId,
      subjectName: s.subjectName,
      accuracy:
        s.accuracy === null ? "" : String(Math.round(s.accuracy * 100) / 100),
      correctCount: s.correctCount === null ? "" : String(s.correctCount),
      totalCount: s.totalCount === null ? "" : String(s.totalCount),
    })) ?? [],
  );
  const [wrongs, setWrongs] = useState<MockWrong[]>(exam?.wrongQuestions ?? []);
  const subjectChoices = [
    ...new Map([
      ...catalog.subjects.map(
        (s) => [s.id, { id: s.id, name: s.name }] as const,
      ),
      ...subjects.map(
        (s) =>
          [
            s.subjectId,
            {
              id: s.subjectId,
              name:
                s.subjectName ||
                catalog.subjects.find((v) => v.id === s.subjectId)?.name ||
                s.subjectId,
            },
          ] as const,
      ),
      ...wrongs.map(
        (w) =>
          [
            w.subjectId,
            {
              id: w.subjectId,
              name:
                w.subjectName ||
                subjects.find((s) => s.subjectId === w.subjectId)
                  ?.subjectName ||
                catalog.subjects.find((v) => v.id === w.subjectId)?.name ||
                w.subjectId,
            },
          ] as const,
      ),
    ]).values(),
  ];
  const close = () => {
    if (!busy) dirty ? setDiscard(true) : onClose();
  };
  const optional = (text: string) => (text.trim() === "" ? null : Number(text));
  const setWrong = (index: number, patch: Partial<MockWrong>) => {
    setDirty(true);
    setWrongs((list) =>
      list.map((w, i) => (i === index ? { ...w, ...patch } : w)),
    );
  };
  const save = async () => {
    setError("");
    if (
      !title.trim() ||
      !date ||
      score.trim() === "" ||
      maxScore.trim() === ""
    ) {
      setTab(0);
      setError("请填写模考名称、日期、成绩和满分。");
      return;
    }
    const input: MockExamInput = {
      title,
      ...(paperId || exam?.paperId ? { paperId: paperId || null } : {}),
      platform,
      date,
      score: Number(score),
      maxScore: Number(maxScore),
      note,
      subjects: subjects.map((s) => ({
        ...s,
        accuracy:
          s.correctCount !== "" && s.totalCount !== ""
            ? null
            : optional(s.accuracy),
        correctCount: optional(s.correctCount),
        totalCount: optional(s.totalCount),
      })),
      wrongQuestions: wrongs,
      ...(sourceUrl.trim()
        ? {
            source: {
              provider:
                exam?.source?.provider || platform.trim() || "external",
              recordId: exam?.source?.recordId || id,
              url: sourceUrl.trim(),
            },
          }
        : {}),
    };
    setBusy(true);
    try {
      exam
        ? await api.updateMockExam(id, exam.version, input, !!paperId && paperId === exam.paperId && title.trim() !== exam.title)
        : await api.createMockExam(id, input);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Dialog
        open
        fullWidth
        maxWidth="md"
        onClose={close}
        aria-labelledby="mock-editor-heading"
        className="mock-dialog"
      >
        <DialogTitle id="mock-editor-title">
          <span id="mock-editor-heading">
            {exam ? "编辑模考记录" : "录入模考成绩"}
          </span>
          <IconButton aria-label="关闭模考编辑" disabled={busy} onClick={close}>
            <X size={20} />
          </IconButton>
        </DialogTitle>
        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          variant="fullWidth"
          aria-label="模考记录内容"
        >
          <Tab label="成绩信息" />
          <Tab label="科目表现" count={subjects.length || undefined} />
          <Tab label="模考错题" count={wrongs.length || undefined} />
        </Tabs>
        <DialogContent>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <fieldset
            disabled={busy}
            className="mock-form"
            data-pending-edit={dirty || busy || undefined}
            onChange={() => setDirty(true)}
          >
            {tab === 0 && (
              <div className="mock-fields">
                {!fixedPaper && <TextField
                  className="full"
                  label="关联试卷"
                  select
                  value={paperId}
                  helperText={paperChoiceError ? "试卷列表暂未加载，仍可保存本场成绩。" : "选择后可从该试卷查看这次成绩。"}
                  onChange={(e) => {
                    const chosen = paperChoices.find((p) => p.id === e.target.value);
                    setPaperId(e.target.value);
                    if (chosen) {
                      setTitle(chosen.title);
                      if (!exam) setMaxScore(String(chosen.maxScore));
                    }
                  }}
                >
                  <MenuItem value="">不关联试卷</MenuItem>
                  {paperId && !paperChoices.some((p) => p.id === paperId) &&
                    <MenuItem value={paperId}>{title}</MenuItem>}
                  {paperChoices.map((p) => <MenuItem key={p.id} value={p.id}>
                    {p.title}
                  </MenuItem>)}
                </TextField>}
                <TextField
                  className="full"
                  label={paperId ? "试卷名称" : "模考名称"}
                  helperText={paperId && exam?.paperId === paperId ? "改名后，这套试卷及其所有记录都会同步显示新名称。" : undefined}
                  disabled={!!paperId && exam?.paperId !== paperId}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  slotProps={{ htmlInput: { maxLength: 160 } }}
                />
                <TextField
                  label="考试日期"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                  required
                />
                <TextField
                  label="考试平台（选填）"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                />
                <TextField
                  label="成绩"
                  type="number"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  slotProps={{ htmlInput: { min: 0, step: "any" } }}
                  required
                />
                <TextField
                  label="满分"
                  type="number"
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  slotProps={{ htmlInput: { min: 0.01, step: "any" } }}
                  required
                />
                <TextField
                  className="full"
                  label="原平台或原卷链接（选填）"
                  placeholder="https://..."
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
                <TextField
                  className="full"
                  label="考试备注（选填）"
                  multiline
                  minRows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            )}
            {tab === 1 && (
              <>
                <p className="analytics-caption">
                  填写平台提供的正确率，或填写答对题数和总题数，由系统计算。未填写的科目不会按
                  0% 统计。
                </p>
                {subjects.map((s, i) => (
                  <div className="mock-subject-row" key={i}>
                    <TextField
                      select
                      size="small"
                      label="科目"
                      value={s.subjectId}
                      onChange={(e) =>
                        setSubjects((list) =>
                          list.map((v, n) =>
                            i === n
                              ? {
                                  ...v,
                                  subjectId: e.target.value,
                                  subjectName: subjectChoices.find(
                                    (choice) => choice.id === e.target.value,
                                  )?.name,
                                }
                              : v,
                          ),
                        )
                      }
                    >
                      {subjectChoices.map((v) => (
                        <MenuItem
                          value={v.id}
                          key={v.id}
                          disabled={subjects.some(
                            (x, n) => n !== i && x.subjectId === v.id,
                          )}
                        >
                          {v.name}
                        </MenuItem>
                      ))}
                    </TextField>
                    {(
                      [
                        ["accuracy", "正确率（%）"],
                        ["correctCount", "答对题数"],
                        ["totalCount", "总题数"],
                      ] as const
                    ).map(([key, label]) => (
                      <TextField
                        size="small"
                        type="number"
                        key={key}
                        label={label}
                        disabled={
                          key === "accuracy" &&
                          s.correctCount !== "" &&
                          s.totalCount !== ""
                        }
                        value={
                          key === "accuracy" &&
                          s.correctCount !== "" &&
                          s.totalCount !== "" &&
                          Number(s.totalCount) > 0
                            ? Math.round(
                                (Number(s.correctCount) /
                                  Number(s.totalCount)) *
                                  10000,
                              ) / 100
                            : s[key]
                        }
                        onChange={(e) =>
                          setSubjects((list) =>
                            list.map((v, n) =>
                              i === n ? { ...v, [key]: e.target.value } : v,
                            ),
                          )
                        }
                        slotProps={{
                          htmlInput: {
                            min: 0,
                            step: key === "accuracy" ? "any" : 1,
                          },
                        }}
                      />
                    ))}
                    <IconButton
                      aria-label={`移除科目 ${i + 1}`}
                      onClick={() => {
                        setDirty(true);
                        setSubjects((list) => list.filter((_, n) => n !== i));
                      }}
                    >
                      <Trash2 size={17} />
                    </IconButton>
                  </div>
                ))}
                <Button
                  startIcon={<Plus size={16} />}
                  disabled={
                    !catalog.subjects.some(
                      (s) => !subjects.some((v) => v.subjectId === s.id),
                    )
                  }
                  onClick={() => {
                    setDirty(true);
                    setSubjects((list) => [
                      ...list,
                      {
                        subjectId: catalog.subjects.find(
                          (s) => !list.some((v) => v.subjectId === s.id),
                        )!.id,
                        accuracy: "",
                        correctCount: "",
                        totalCount: "",
                      },
                    ]);
                  }}
                >
                  添加科目
                </Button>
              </>
            )}
            {tab === 2 && (
              <>
                <p className="analytics-caption">
                  记录题干、知识点或复习笔记。选择题库和章节可细化薄弱点分析；关联题号可直接练习题库中的对应题目。
                </p>
                {wrongs.map((w, i) => {
                  const chapters =
                    catalog.banks
                      .find((b) => b.id === w.bankId)
                      ?.subjects.find((s) => s.id === w.subjectId)?.chapters ??
                    [];
                  return (
                    <section
                      className="mock-wrong-editor"
                      key={w.id}
                      aria-label={`错题 ${i + 1}`}
                    >
                      <div className="analytics-row">
                        <strong>错题 {i + 1}</strong>
                        <IconButton
                          aria-label={`移除错题 ${i + 1}`}
                          onClick={() => {
                            setDirty(true);
                            setWrongs((list) => list.filter((_, n) => n !== i));
                          }}
                        >
                          <Trash2 size={17} />
                        </IconButton>
                      </div>
                      <div className="mock-fields">
                        <TextField
                          size="small"
                          select
                          label="所属科目"
                          value={w.subjectId}
                          onChange={(e) =>
                            setWrong(i, {
                              subjectId: e.target.value,
                              subjectName: subjectChoices.find(
                                (choice) => choice.id === e.target.value,
                              )?.name,
                              bankId: null,
                              chapterId: null,
                              questionId: null,
                            })
                          }
                        >
                          {subjectChoices.map((s) => (
                            <MenuItem key={s.id} value={s.id}>
                              {s.name}
                            </MenuItem>
                          ))}
                        </TextField>
                        <TextField
                          size="small"
                          select
                          label="题库（选填）"
                          value={w.bankId ?? ""}
                          slotProps={{
                            inputLabel: { shrink: true },
                            select: { displayEmpty: true },
                          }}
                          onChange={(e) =>
                            setWrong(i, {
                              bankId: e.target.value || null,
                              chapterId: null,
                            })
                          }
                        >
                          <MenuItem value="">未关联题库</MenuItem>
                          {w.bankId &&
                            !catalog.banks.some(
                              (b) =>
                                b.id === w.bankId &&
                                b.subjects.some((s) => s.id === w.subjectId),
                            ) && (
                              <MenuItem value={w.bankId}>
                                {w.bankId === "mock-exams"
                                  ? "模考题目"
                                  : w.bankId}
                              </MenuItem>
                            )}
                          {catalog.banks
                            .filter((b) =>
                              b.subjects.some((s) => s.id === w.subjectId),
                            )
                            .map((b) => (
                              <MenuItem key={b.id} value={b.id}>
                                {b.name}
                              </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                          size="small"
                          select
                          label="章节（选填）"
                          disabled={!w.bankId}
                          value={w.chapterId ?? ""}
                          slotProps={{
                            inputLabel: { shrink: true },
                            select: { displayEmpty: true },
                          }}
                          onChange={(e) =>
                            setWrong(i, { chapterId: e.target.value || null })
                          }
                        >
                          <MenuItem value="">未指定章节</MenuItem>
                          {chapters.map((c) => (
                            <MenuItem key={c.id} value={c.id}>
                              {c.name}
                            </MenuItem>
                          ))}
                        </TextField>
                        <TextField
                          size="small"
                          label="关联题库题号（选填）"
                          value={w.questionId ?? ""}
                          onChange={(e) =>
                            setWrong(i, { questionId: e.target.value || null })
                          }
                        />
                        <TextField
                          className="full"
                          label="题干或知识点"
                          multiline
                          minRows={3}
                          value={w.content}
                          onChange={(e) =>
                            setWrong(i, { content: e.target.value })
                          }
                        />
                        <TextField
                          label="我的答案（选填）"
                          multiline
                          value={w.yourAnswer}
                          onChange={(e) =>
                            setWrong(i, { yourAnswer: e.target.value })
                          }
                        />
                        <TextField
                          label="参考答案（选填）"
                          multiline
                          value={w.correctAnswer}
                          onChange={(e) =>
                            setWrong(i, { correctAnswer: e.target.value })
                          }
                        />
                        <TextField
                          className="full"
                          label="解析与复习笔记（选填）"
                          multiline
                          minRows={2}
                          value={w.explanation}
                          onChange={(e) =>
                            setWrong(i, { explanation: e.target.value })
                          }
                        />
                      </div>
                    </section>
                  );
                })}
                <Button
                  startIcon={<Plus size={16} />}
                  disabled={!catalog.subjects.length || wrongs.length >= 300}
                  onClick={() => {
                    setDirty(true);
                    setWrongs((list) => [
                      ...list,
                      {
                        id: crypto.randomUUID(),
                        subjectId: catalog.subjects[0].id,
                        bankId: null,
                        chapterId: null,
                        questionId: null,
                        content: "",
                        yourAnswer: "",
                        correctAnswer: "",
                        explanation: "",
                        reviewed: false,
                      },
                    ]);
                  }}
                >
                  添加错题
                </Button>
              </>
            )}
          </fieldset>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={close}>
            取消
          </Button>
          <Button variant="contained" disabled={busy} onClick={save}>
            {busy ? "正在保存…" : "保存模考记录"}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={discard}
        onClose={() => setDiscard(false)}
        aria-labelledby="mock-discard-heading"
      >
        <DialogTitle id="mock-discard-heading">放弃未保存的修改？</DialogTitle>
        <DialogContent>这次编辑尚未保存，已有记录会保留。</DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscard(false)}>继续编辑</Button>
          <Button color="error" onClick={onClose}>
            放弃修改
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
