import { parsePastId, pastId, pastLabel } from "../../shared/past-exams";
import type { QuestionPaper } from "../../shared/types";

function pastFilterLabel(id: string) {
  const { year, batch } = parsePastId(id);
  if (!year && !batch) return "全部年份与批次";
  if (!year)
    return batch === "unknown"
      ? "历年（批次未注明）"
      : "历年" + pastLabel("", batch);
  if (year === "unknown" && batch === "unknown") return "年份及批次未注明";
  return batch ? pastLabel(year, batch) : pastLabel(year, "") + "（全部批次）";
}

/** A question can appear in several years. Use the distinct count for each scope. */
export function pastFilters(
  papers: Pick<QuestionPaper, "id" | "count">[] | undefined,
  value: string,
  total?: number,
) {
  const counts = new Map(
    papers?.filter(({ count }) => count > 0).map(({ id, count }) => [id, count]),
  );
  const { year } = parsePastId(value);
  const wholeYear = pastId(year);
  // Never silently switch to the same batch in a different year.
  const available =
    !papers || !value || counts.has(value)
      ? value
      : counts.has(wholeYear)
        ? wholeYear
        : "";

  const option = (id: string, separatorBefore = false) => ({
    separatorBefore,
    id,
    name: pastFilterLabel(id),
    count: id ? counts.get(id) : total,
  });
  const options = [option("")];
  if (!papers) {
    if (value) options.push(option(value));
    return { available, options, label: pastFilterLabel(value) };
  }

  const years = new Set<string>();
  for (const id of counts.keys()) {
    const { year } = parsePastId(id);
    if (year) years.add(year);
  }
  const summaries: string[] = [];
  for (const y of [...years].sort(
    (a, b) => (Number(b) || 0) - (Number(a) || 0),
  )) {
    const periods = ["1", "2", "unknown"]
      .map((b) => pastId(y, b))
      .filter((id) => counts.has(id));
    const all = pastId(y);
    // Keep old year-only links selected without listing a lone batch twice.
    if (periods.length === 1 && available === all) {
      options.push({ ...option(periods[0]), id: all });
    } else {
      for (const id of periods) options.push(option(id));
      if (counts.has(all) && periods.length !== 1) summaries.push(all);
    }
  }
  for (const batch of ["1", "2", "unknown"]) {
    const id = pastId("", batch);
    if (counts.has(id) && (years.size > 1 || value === id)) summaries.push(id);
  }
  summaries.forEach((id, i) => options.push(option(id, i === 0)));
  const label =
    options.find((item) => item.id === value)?.name ?? pastFilterLabel(value);
  return { available, options, label };
}
