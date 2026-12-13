export function questionUrl(id: string): string {
  const origin =
    globalThis.location?.origin ??
    `http://127.0.0.1:${process.env.PORT ?? 4318}`;
  return `${origin}/#/practice?id=${encodeURIComponent(id)}`;
}

export function questionMarkdownLink(id: string): string {
  return `[${id}](${questionUrl(id)})`;
}
