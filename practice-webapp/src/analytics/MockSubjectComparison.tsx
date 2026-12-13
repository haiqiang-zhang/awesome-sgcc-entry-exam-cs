import { MenuItem, TextField } from "@/components/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Panel } from "../components/Common";
import type { MockTrendSeries } from "./mock-trend";
import { useAnalyticsChoice } from "./use-analytics-choice";

export function MockSubjectComparison({
  series,
}: {
  series: MockTrendSeries[];
}) {
  const [previousSort] = useAnalyticsChoice("subject-sort-accuracy", "");
  const [savedOrder, setOrder] = useAnalyticsChoice(
    "mock-subject-order",
    previousSort === "模考正确率 · 从高到低" ? "desc" : "asc",
  );
  const order = savedOrder === "desc" ? "desc" : "asc";
  const subjects = series
    .filter((s) => s.kind === "subject")
    .map((s) => {
      const rates = s.values.filter((v): v is number => v !== null);
      const average = rates.length
        ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length
        : null;
      return { id: s.id, name: s.label, count: rates.length, average };
    })
    .sort((a, b) => {
      if (a.average === null || b.average === null)
        return Number(a.average === null) - Number(b.average === null);
      return order === "desc" ? b.average - a.average : a.average - b.average;
    });
  if (!subjects.length) return null;
  return (
    <Panel
      title="模考科目对比"
      action={
        <TextField
          select
          size="small"
          label="模考科目排序"
          value={order}
          onChange={(event) => setOrder(event.target.value)}
        >
          <MenuItem value="asc">正确率 · 从低到高</MenuItem>
          <MenuItem value="desc">正确率 · 从高到低</MenuItem>
        </TextField>
      }
    >
      <Table aria-label="模考科目对比">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">科目</TableHead>
            <TableHead scope="col" className="text-right">
              有成绩的场次
            </TableHead>
            <TableHead scope="col" className="text-right">
              平均正确率
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {subjects.map((s) => (
            <TableRow key={s.id}>
              <TableHead scope="row" className="whitespace-normal">
                {s.name}
              </TableHead>
              <TableCell className="text-right tabular-nums">
                {s.count}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {s.average === null ? "—" : `${Number(s.average.toFixed(1))}%`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
