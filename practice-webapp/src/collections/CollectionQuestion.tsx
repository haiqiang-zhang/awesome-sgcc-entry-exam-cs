import { memo, useEffect, useState } from "react";
import { IconButton, Tooltip } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ArrowRight, FilePenLine, FileText, Star } from "lucide-react";
import { hasNote } from "../../shared/collections";
import type { QuestionListItem } from "../../shared/types";
import { formatDate, plain } from "../api";
import { Markdown } from "../components/Markdown";
import {
  LearningLabels,
  QuestionAttributes,
} from "../components/QuestionLabels";

export const CollectionQuestion = memo(function CollectionQuestion({
  question: q,
  showNotes,
  pending,
  readOnly,
  onFavorite,
  onEdit,
  onReview,
}: {
  question: QuestionListItem;
  showNotes: boolean;
  pending: boolean;
  readOnly: boolean;
  onFavorite: (question: QuestionListItem) => void;
  onEdit: (question: QuestionListItem) => void;
  onReview: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(showNotes);
  useEffect(() => {
    setOpen(showNotes);
  }, [showNotes]);
  return (
    <article className="collection-question" data-question-id={q.id}>
      <div className="collection-question-top">
        <QuestionAttributes question={q} summary />
        <Tooltip title={q.state.favorite ? "取消收藏" : "收藏题目"}>
          <IconButton
            aria-label={q.state.favorite ? "取消收藏" : "收藏题目"}
            aria-pressed={q.state.favorite}
            disabled={pending}
            onClick={() => onFavorite(q)}
          >
            <Star
              size={21}
              fill={q.state.favorite ? "#c9a15a" : "none"}
              color={q.state.favorite ? "#b18b46" : "#66748b"}
            />
          </IconButton>
        </Tooltip>
      </div>
      <button
        className="collection-question-stem"
        onClick={() => onReview(q.id)}
      >
        {plain(q.stem) || "图片题，点击查看题目"}
      </button>
      <LearningLabels state={q.state} />
      <div className="collection-question-meta">
        <code>{q.id}</code>
        <span>
          {q.state.lastAttemptAt
            ? `上次作答 ${formatDate(q.state.lastAttemptAt)}`
            : q.state.simulationAnswer
              ? `模考作答 ${formatDate(new Date(q.state.simulationAnswer.submittedAt).toISOString())}`
              : q.state.reviewSources?.includes("mock")
                ? "模考错题"
                : "暂无作答记录"}
        </span>
      </div>
      {hasNote(q.state) && open && (
        <div className="collection-note-preview">
          <div className="collection-note-heading">
            <FileText size={16} />
            <strong>我的笔记</strong>
            <Button
              variant="ghost"
              size="sm"
              disabled={readOnly}
              onClick={() => onEdit(q)}
            >
              <FilePenLine size={14} />
              编辑笔记
            </Button>
          </div>
          <div
            className={
              expanded
                ? "collection-note-body expanded"
                : "collection-note-body"
            }
          >
            <Markdown>{q.state.note}</Markdown>
          </div>
          <button
            className="collection-note-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起全文" : "展开全文"}
          </button>
        </div>
      )}
      <div className="collection-question-actions">
        {hasNote(q.state) ? (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <FileText size={16} />

            {open ? "收起笔记" : "查看笔记"}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            disabled={readOnly}
            onClick={() => onEdit(q)}
          >
            <FilePenLine size={16} />
            添加笔记
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => onReview(q.id)}>
          查看题目
          <ArrowRight size={15} />
        </Button>
      </div>
    </article>
  );
});
