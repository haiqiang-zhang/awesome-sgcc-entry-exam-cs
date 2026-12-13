import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

export const Markdown = memo(function Markdown({
  children,
  path = "",
}: {
  children: string;
  path?: string;
}) {
  const url = (value: string) => {
    if (/^(https?:|\/|#)/.test(value)) return value;
    const base = path
      .replace(/^content\//, "")
      .split("/")
      .slice(0, -1)
      .join("/");
    return `/content/${base ? `${base}/` : ""}${value}`;
  };
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          img: (props) => (
            <img {...props} src={url(props.src || "")} loading="lazy" />
          ),
          a: (props) => (
            <a
              {...props}
              href={url(props.href || "")}
              target="_blank"
              rel="noreferrer"
            />
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
