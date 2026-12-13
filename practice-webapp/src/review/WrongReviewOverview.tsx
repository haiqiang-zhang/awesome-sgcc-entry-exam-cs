import { BookMarked } from "lucide-react";
import type { WrongReviewOverview as Overview } from "../../shared/wrong-review";
import { ReviewStatusOverview } from "./ReviewStatusOverview";
import "./wrong-review.css";
export function WrongReviewOverview({
  stats,
  loading,
  error,
  retry,
  filter,
  onFilter,
}: {
  stats?: Overview;
  loading: boolean;
  error: string;
  retry: () => void;
  filter: string;
  onFilter: (value: string) => void;
}) {
  const rate =
    loading || error || !stats?.total
      ? "—"
      : `${Math.round((stats.corrected / stats.total) * 100)}%`;
  return (
    <ReviewStatusOverview
      className="wrong-review-overview"
      title="错题概况"
      label="错题复习概况"
      description="当前筛选范围 · 按题目去重统计"
      icon={<BookMarked size={22} />}
      action={
        <div className="wrong-review-ratio">
          <strong>{rate}</strong>
          <span>已订正占比</span>
        </div>
      }
      items={[
        { id: "all-wrong", label: "全部错题", count: stats?.total ?? 0 },
        {
          id: "wrong",
          label: "待订正",
          count: stats?.pending ?? 0,
          color: "var(--danger)",
        },
        {
          id: "corrected",
          label: "已订正",
          count: stats?.corrected ?? 0,
          color: "var(--corrected)",
        },
      ]}
      total={stats?.total ?? 0}
      selected={filter}
      loading={loading}
      error={error}
      retry={retry}
      onSelect={onFilter}
      note="点击状态筛选题目。订正后保留历史错误记录，再次答错会回到待订正。"
    />
  );
}
