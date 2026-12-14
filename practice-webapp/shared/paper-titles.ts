import type { QuestionBank } from "./types.ts";

// Use the source ID, since some papers have no publisher in their title.
// GWZPKS is 奕诚's exam site. The 与伴 paper was hosted on 二胖题海.
const providers: [RegExp, string, RegExp][] = [
  [/^vivi-/, "VV", /^vivi/i],
  [/^(?:archive-)?(?:yicheng|gwzpks)-/, "YC", /^奕诚(?:教育)?/],
  [/^(?:archive-)?hengzhen-/, "HZ", /^衡真(?:教育)?/],
  [/^tianxing-/, "TX", /^天行(?:教育)?/],
  [/^archive-luoyan-/, "LY", /^珞研(?:教育)?/],
  [/^archive-erpangtihai-20261011$/, "YB", /^与伴/],
];

export function paperTitle(
  id: string,
  original: string,
  source: "catalog" | "saved" = "catalog",
): string {
  const provider = providers.find(([pattern]) => pattern.test(id));
  if (!provider) return original;
  const [, code, publisher] = provider;
  const title = original.trim();
  const coded = title.startsWith(code + " ");
  // Keep personal names that don't carry a publisher prefix.
  if (source === "saved" && !coded && !publisher.test(title)) return original;
  const name = (coded ? title.slice(code.length).trimStart() : title)
    .replace(publisher, "")
    .trimStart()
    // Some 2027 papers use "27模拟卷" or "27新考纲" for the cohort.
    .replace(/^(?:(?:20)?2[67]\s*届|27(?=模拟卷|新考纲))\s*/, "");
  // The archive date is not the cohort: this paper follows the 2026 syllabus.
  const cohort = id === "archive-luoyan-20261002" ? "26届" : "27届";
  return name ? [code, cohort, name].join(" ") : title;
}

export function paperBankName(bank: QuestionBank): string {
  return bank.id.startsWith("simulation-")
    ? paperTitle(bank.id.slice("simulation-".length), bank.name)
    : bank.name;
}
