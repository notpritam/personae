// apps/web/src/components/markdown.tsx
// Tiny markdown renderer for the subset our generated .md files use: H1/H2/H3
// headings, "- " bullets, **bold**, *italic*, and paragraph breaks on blank
// lines. Kept dependency-free so the dashboard doesn't pull a full markdown
// pipeline for files this simple. Not a general-purpose renderer.

import { Fragment, memo, type ReactElement, type ReactNode } from "react";

interface MarkdownProps {
  body: string;
}

interface Block {
  kind: "h1" | "h2" | "h3" | "ul" | "p";
  lines: string[];
}

function blockize(body: string): Block[] {
  const lines = body.replaceAll(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let current: Block | null = null;

  const push = (): void => {
    if (current && current.lines.length > 0) blocks.push(current);
    current = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.length === 0) {
      push();
      continue;
    }
    if (line.startsWith("# ")) {
      push();
      blocks.push({ kind: "h1", lines: [line.slice(2)] });
      continue;
    }
    if (line.startsWith("## ")) {
      push();
      blocks.push({ kind: "h2", lines: [line.slice(3)] });
      continue;
    }
    if (line.startsWith("### ")) {
      push();
      blocks.push({ kind: "h3", lines: [line.slice(4)] });
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      if (current?.kind === "ul") current.lines.push(line.slice(2));
      else {
        push();
        current = { kind: "ul", lines: [line.slice(2)] };
      }
      continue;
    }
    if (current?.kind === "p") current.lines.push(line);
    else {
      push();
      current = { kind: "p", lines: [line] };
    }
  }
  push();
  return blocks;
}

const BOLD_RE = /\*\*([^*]+?)\*\*/g;
const ITALIC_RE = /(?<!\*)\*([^*\n]+?)\*(?!\*)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let key = 0;

  // Apply bold first, then italics on the result. We render via a flat tokenize
  // pass for predictability — no nested formatting support, which is fine for
  // our generated content.
  const segments: { text: string; bold: boolean; italic: boolean }[] = [];
  segments.push({ text, bold: false, italic: false });

  const tokenize = (re: RegExp, flag: "bold" | "italic"): void => {
    const next: typeof segments = [];
    for (const seg of segments) {
      if (seg.bold || seg.italic) {
        next.push(seg);
        continue;
      }
      let last = 0;
      let match: RegExpExecArray | null;
      re.lastIndex = 0;
      while ((match = re.exec(seg.text)) !== null) {
        if (match.index > last) {
          next.push({ text: seg.text.slice(last, match.index), bold: false, italic: false });
        }
        next.push({ text: match[1] ?? "", bold: flag === "bold", italic: flag === "italic" });
        last = match.index + match[0].length;
      }
      if (last < seg.text.length) {
        next.push({ text: seg.text.slice(last), bold: false, italic: false });
      }
    }
    segments.length = 0;
    segments.push(...next);
  };

  tokenize(BOLD_RE, "bold");
  tokenize(ITALIC_RE, "italic");

  for (const seg of segments) {
    if (seg.text.length === 0) continue;
    if (seg.bold) out.push(<strong key={key++}>{seg.text}</strong>);
    else if (seg.italic) out.push(<em key={key++}>{seg.text}</em>);
    else out.push(<Fragment key={key++}>{seg.text}</Fragment>);
  }
  return out;
}

function MarkdownImpl({ body }: MarkdownProps): ReactElement {
  const blocks = blockize(body);
  return (
    <div className="text-sm text-gray-800 space-y-3 leading-relaxed">
      {blocks.map((b, i) => {
        if (b.kind === "h1")
          return (
            <h1 key={i} className="text-base font-semibold text-gray-900 mt-1">
              {inline(b.lines[0] ?? "")}
            </h1>
          );
        if (b.kind === "h2")
          return (
            <h2 key={i} className="text-sm font-semibold text-gray-900 mt-2 uppercase tracking-wide">
              {inline(b.lines[0] ?? "")}
            </h2>
          );
        if (b.kind === "h3")
          return (
            <h3 key={i} className="text-sm font-medium text-gray-800">
              {inline(b.lines[0] ?? "")}
            </h3>
          );
        if (b.kind === "ul")
          return (
            <ul key={i} className="list-disc list-outside pl-5 space-y-1">
              {b.lines.map((line, j) => (
                <li key={j}>{inline(line)}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} className="whitespace-pre-wrap">
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 ? "\n" : null}
                {inline(line)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export const Markdown = memo(MarkdownImpl);
Markdown.displayName = "Markdown";
