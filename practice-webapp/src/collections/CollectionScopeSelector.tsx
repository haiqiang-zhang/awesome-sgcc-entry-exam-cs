import { MenuItem, TextField } from "@/components/controls";
import {
  COLLECTIONS,
  type Collection,
  type CollectionOverview,
} from "../../shared/collections";
const labels: Record<Collection, string> = {
  saved: "全部",
  favorites: "收藏",
  notes: "笔记",
  both: "收藏和笔记",
};
export function CollectionScopeSelector({
  value,
  counts,
  loading,
  error,
  onChange,
}: {
  value: Collection;
  counts?: CollectionOverview["collections"];
  loading: boolean;
  error: string;
  onChange: (value: Collection) => void;
}) {
  return (
    <TextField
      select
      size="small"
      label="内容范围"
      value={value}
      onChange={(e) => onChange(e.target.value as Collection)}
    >
      {COLLECTIONS.map((option) => (
        <MenuItem key={option} value={option}>
          {labels[option]} ·{" "}
          {loading || error ? "—" : (counts?.[option] ?? "—")}
        </MenuItem>
      ))}
    </TextField>
  );
}
