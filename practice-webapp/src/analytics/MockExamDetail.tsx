import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Pagination,
  TextField,
} from "@/components/controls";
import {
  ArrowRight,
  Ellipsis,
  ExternalLink,
  Pencil,
  Play,
  Trash2,
  X,
} from "lucide-react";
import type { Catalog } from "../../shared/types";
import { api, startPractice, useResource } from "../api";
import { ErrorState, Loading } from "../components/Common";
import { Markdown } from "../components/Markdown";
import { MockExamEditor } from "./MockExamEditor";
import { MockWrongCard } from "./MockWrongCard";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import "./analytics.css";

const scoreText = (value: number) => String(Math.round(value * 100) / 100);
export function MockExamDetail({
  examId,
  catalog,
  revision,
  onClose,
  changed,
}: {
  examId: string;
  catalog: Catalog;
  revision: number;
  onClose: () => void;
  changed: () => void;
}) {
  const resource = useResource(
    (signal) => api.mockExam(examId, signal),
    [examId, revision],
    { domains: ["learning", "content", "analytics"] },
  );
  const [editing, setEditing] = useState(false),
    [deleting, setDeleting] = useState(false),
    [actionsOpen, setActionsOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [noteEdit, setNoteEdit] = useState<{
    version: number;
    text: string;
  } | null>(null);
  const [wrongFilter, setWrongFilter] = useState("wrong"),
    [subject, setSubject] = useState(""),
    [page, setPage] = useState(1);
  const detail = resource.data;
  const subjectName = (id: string) =>
    detail?.subjects.find((s) => s.subjectId === id)?.subjectName ||
    detail?.wrongQuestions.find((w) => w.subjectId === id)?.subjectName ||
    catalog.subjects.find((s) => s.id === id)?.name ||
    id;
  const subjects = [
    ...new Set(detail?.wrongQuestions.map((w) => w.subjectId) ?? []),
  ];
  const wrongs =
    detail?.wrongQuestions.filter(
      (w) =>
        (!subject || w.subjectId === subject) &&
        (wrongFilter === "all-wrong" ||
          w.reviewed === (wrongFilter === "corrected")),
    ) ?? [];
  const pages = Math.max(1, Math.ceil(wrongs.length / 10)),
    currentPage = Math.min(page, pages);
  const practiceParams = {
    reviewSource: "mock",
    exam: examId,
    filter: wrongFilter,
    ...(subject ? { subject } : {}),
  };
  const saveNote = async () => {
    if (!noteEdit || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.updateMockExamNote(examId, noteEdit.version, noteEdit.text);
      setNoteEdit(null);
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!detail) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteMockExam(detail.id, detail.version);
      changed();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Dialog
        open={!editing && !noteEdit}
        maxWidth="md"
        onClose={() => !busy && onClose()}
        aria-labelledby="mock-detail-heading"
        className="mock-dialog mock-result-drawer"
      >
        <DialogTitle id="mock-detail-titlebar">
          <span id="mock-detail-heading">{detail?.title || "模考详情"}</span>
          <div className="mock-detail-actions">
            {detail && (!detail.readOnly || detail.editableNote) && (
              <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
                <PopoverTrigger asChild>
                  <IconButton aria-label="更多记录操作" disabled={busy}>
                    <Ellipsis size={20} />
                  </IconButton>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  aria-label="记录操作"
                  className="mock-record-menu"
                >
                  <Button
                    disabled={busy || resource.loading}
                    startIcon={<Pencil size={16} />}
                    onClick={() => {
                      setActionsOpen(false);
                      setError("");
                      if (detail.editableNote)
                        setNoteEdit({
                          version: detail.version,
                          text: detail.note,
                        });
                      else setEditing(true);
                    }}
                  >
                    {detail.editableNote ? "编辑备注" : "编辑记录"}
                  </Button>
                  <Button
                    disabled={busy}
                    color="error"
                    startIcon={<Trash2 size={16} />}
                    onClick={() => {
                      setActionsOpen(false);
                      setDeleting(true);
                    }}
                  >
                    删除记录
                  </Button>
                </PopoverContent>
              </Popover>
            )}
            <IconButton
              aria-label="关闭模考详情"
              disabled={busy}
              onClick={onClose}
            >
              <X size={20} />
            </IconButton>
          </div>
        </DialogTitle>
        <DialogContent dividers>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          {resource.error ? (
            <ErrorState message={resource.error} retry={resource.reload} />
          ) : !detail ? (
            <Loading />
          ) : (
            <>
              <div className="mock-detail-summary">
                <small>成绩</small>
                <span>
                  <strong>{scoreText(detail.score)}</strong> / {detail.maxScore}{" "}
                  分
                </span>
                <p>
                  {detail.date} · {detail.platform || "未填写平台"}
                  {detail.maxScore > 0 &&
                    ` · 得分率 ${Math.round((detail.score / detail.maxScore) * 1000) / 10}%`}
                  {detail.paperMaxScore != null &&
                    detail.paperMaxScore !== detail.maxScore &&
                    ` · 卷面 ${detail.paperMaxScore} 分，${detail.ungradedCount ?? 0} 题暂不计分`}
                </p>
              </div>
              {detail.simulationSessionId && (
                <Button
                  component="a"
                  href={`#/exams?run=${encodeURIComponent(detail.simulationSessionId)}`}
                  variant="contained"
                  className="mock-open-paper"
                  endIcon={<ArrowRight size={16} />}
                >
                  查看原卷与作答
                  {detail.reviewCount ? `（${detail.reviewCount} 题）` : ""}
                </Button>
              )}
              {!!detail.note && <Markdown>{detail.note}</Markdown>}
              {detail.source?.url && (
                <Button
                  size="small"
                  component="a"
                  href={detail.source.url}
                  target="_blank"
                  rel="noreferrer"
                  endIcon={<ExternalLink size={14} />}
                >
                  原平台记录
                </Button>
              )}
              <h3>各科正确率</h3>
              {detail.subjects.length ? (
                <div className="mock-subject-bars">
                  {detail.subjects.map((s) => (
                    <div key={s.subjectId}>
                      <span>{subjectName(s.subjectId)}</span>
                      <div className="analytics-meter">
                        <span style={{ width: `${s.accuracy ?? 0}%` }} />
                      </div>
                      <strong>
                        {s.accuracy === null
                          ? "—"
                          : `${Math.round(s.accuracy * 10) / 10}%`}
                      </strong>
                      <small>
                        {s.totalCount === null
                          ? "未提供题数"
                          : `${s.correctCount} / ${s.totalCount} 道`}
                      </small>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="analytics-caption">暂无科目数据</p>
              )}
              <div className="mock-wrong-heading">
                <div className="analytics-row" style={{ flexWrap: "wrap" }}>
                  <h3>模考错题 · {detail.wrongQuestions.length}</h3>
                  <Button
                    startIcon={<Play size={16} />}
                    disabled={
                      resource.loading || !wrongs.some((w) => w.questionId)
                    }
                    onClick={() => startPractice(practiceParams)}
                  >
                    {wrongFilter === "corrected" ? "开始复习" : "开始订正"}
                  </Button>
                </div>
                <div className="mock-detail-filters">
                  <TextField
                    select
                    size="small"
                    label="科目"
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setPage(1);
                    }}
                    slotProps={{
                      inputLabel: { shrink: true },
                      select: { displayEmpty: true },
                    }}
                  >
                    <MenuItem value="">全部科目</MenuItem>
                    {subjects.map((id) => (
                      <MenuItem key={id} value={id}>
                        {subjectName(id)}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    size="small"
                    label="订正状态"
                    value={wrongFilter}
                    onChange={(e) => {
                      setWrongFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <MenuItem value="wrong">待订正</MenuItem>
                    <MenuItem value="corrected">已订正</MenuItem>
                    <MenuItem value="all-wrong">全部</MenuItem>
                  </TextField>
                  <span className="analytics-caption">{wrongs.length} 道</span>
                </div>
              </div>
              <p className="analytics-caption">
                订正状态与题库一致，答对后自动更新。
              </p>
              {wrongs
                .slice((currentPage - 1) * 10, currentPage * 10)
                .map((wrong) => (
                  <MockWrongCard
                    key={wrong.id}
                    wrong={wrong}
                    subjectName={subjectName(wrong.subjectId)}
                    exam={
                      detail.source
                        ? {
                            id: detail.id,
                            title: detail.title,
                            date: detail.date,
                          }
                        : undefined
                    }
                    reviewSessionId={detail.simulationSessionId}
                    busy={busy || resource.loading}
                    practiceParams={practiceParams}
                  />
                ))}
              {!wrongs.length && (
                <p className="analytics-caption">当前范围没有错题。</p>
              )}
              {pages > 1 && (
                <div className="mock-wrong-pagination">
                  <Pagination
                    page={currentPage}
                    count={pages}
                    onChange={(_, value) => setPage(value)}
                    size="small"
                  />
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      {noteEdit && (
        <Dialog
          open
          onClose={() => !busy && setNoteEdit(null)}
          aria-labelledby="mock-note-heading"
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle id="mock-note-heading">编辑考试备注</DialogTitle>
          <DialogContent data-pending-edit={busy || noteEdit.text !== detail?.note || undefined}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              fullWidth
              multiline
              minRows={4}
              label="考试备注"
              value={noteEdit.text}
              disabled={busy}
              onChange={(event) =>
                setNoteEdit({ ...noteEdit, text: event.target.value })
              }
            />
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={() => setNoteEdit(null)}>
              取消
            </Button>
            <Button disabled={busy} variant="contained" onClick={saveNote}>
              {busy ? "正在保存…" : "保存备注"}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      {editing && detail && (
        <MockExamEditor
          exam={detail}
          catalog={catalog}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            changed();
          }}
        />
      )}
      <Dialog
        open={deleting}
        onClose={() => !busy && setDeleting(false)}
        aria-labelledby="mock-delete-heading"
      >
        <DialogTitle id="mock-delete-heading">删除这次模考？</DialogTitle>
        <DialogContent>
          {error && <Alert severity="error">{error}</Alert>}“{detail?.title}
          ”的成绩、科目数据和模考错题会一并删除。
          {detail?.simulationSessionId && "本场原卷与个人作答也将从考试记录中移除。"}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDeleting(false)}>
            取消
          </Button>
          <Button disabled={busy} color="error" onClick={remove}>
            {busy ? "正在删除…" : "确认删除"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
