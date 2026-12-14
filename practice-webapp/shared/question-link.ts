const prefix = "sgcc-practice://question/";
const questionId = /^q-[0-9]{6,32}$/;

// Parse only the canonical form. Don't let URL normalization turn a different
// path, query or encoded separator into a valid command for the local app.
export function linkedQuestionId(link: string): string | undefined {
  if (!link.startsWith(prefix)) return;
  const id = link.slice(prefix.length);
  return questionId.test(id) ? id : undefined;
}

export function questionUrl(id: string, native = false): string {
  if (native) {
    if (!questionId.test(id)) throw new Error("题目编号无效");
    return prefix + id;
  }
  const origin =
    globalThis.location?.origin ??
    `http://127.0.0.1:${process.env.PORT ?? 4318}`;
  return `${origin}/#/practice?id=${encodeURIComponent(id)}`;
}

export function questionMarkdownLink(id: string, native = false): string {
  return `[${id}](${questionUrl(id, native)})`;
}
