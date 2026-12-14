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

export function paperTitle(id: string, original: string): string {
  const provider = providers.find(([pattern]) => pattern.test(id));
  if (!provider) return original;
  const [, code, publisher] = provider;
  const name = original.trim().replace(publisher, "").trimStart();
  return name && !name.startsWith(code + " ") ? code + " " + name : name;
}

export function paperBankName(bank: QuestionBank): string {
  return bank.id.startsWith("simulation-")
    ? paperTitle(bank.id.slice("simulation-".length), bank.name)
    : bank.name;
}
