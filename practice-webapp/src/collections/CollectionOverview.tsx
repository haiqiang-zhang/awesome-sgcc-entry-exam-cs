import { Button } from "@/components/ui/button";
import { Layers, Play } from "lucide-react";
import {
  collectionLabels,
  reviewStates,
  type Collection,
  type CollectionOverview as Overview,
} from "../../shared/collections";
import { ReviewStatusOverview } from "../review/ReviewStatusOverview";
export function CollectionOverview({
  stats,
  loading,
  error,
  retry,
  collection,
  filter,
  startDisabled,
  onFilter,
  onStart,
}: {
  stats?: Overview;
  loading: boolean;
  error: string;
  retry: () => void;
  collection: Collection;
  filter: string;
  startDisabled: boolean;
  onFilter: (value: string) => void;
  onStart: () => void;
}) {
  return (
    <ReviewStatusOverview
      title="复习概况"
      label="收藏和笔记复习概况"
      description={`${collectionLabels[collection]} · 按题目统计`}
      icon={<Layers size={22} />}
      action={
        <Button variant="default" disabled={startDisabled} onClick={onStart}>
          <Play size={16} />
          开始复习
        </Button>
      }
      items={[
        { id: "all", label: "全部状态", count: stats?.total ?? 0 },
        ...reviewStates.map((s) => ({ ...s, count: stats?.states[s.id] ?? 0 })),
      ]}
      total={stats?.total ?? 0}
      selected={filter}
      loading={loading}
      error={error}
      retry={retry}
      onSelect={onFilter}
      note="点击学习状态筛选题目。已订正的题目仍保留历史错误记录。"
    />
  );
}
