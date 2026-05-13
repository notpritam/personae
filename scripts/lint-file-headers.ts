// scripts/lint-file-headers.ts
// Custom lint check enforcing Rule 1 of CONVENTIONS.md (2-line file header).

import { readFile } from "node:fs/promises";
import { argv, exit } from "node:process";

export interface CheckResult {
  ok: boolean;
  reason?: string;
  skipped?: string;
}

const ALLOWLIST_PATTERNS: RegExp[] = [
  /\.test\.tsx?$/,
  /\.config\.[cm]?[jt]sx?$/,
  /\.d\.ts$/,
  /^\.[^/]+/, // dotfiles
  /\bnode_modules\b/,
  /\bdist\b/,
  /\bbuild\b/,
  /\.json$/,
  /\.yml$/,
  /\.yaml$/,
  /package\.json$/,
  // Binary / image assets
  /\.png$/,
  /\.jpe?g$/,
  /\.gif$/,
  /\.svg$/,
  /\.ico$/,
  /\.woff2?$/,
  /\.ttf$/,
  /\.eot$/,
];

export function checkFileHeader(path: string, content: string): CheckResult {
  if (ALLOWLIST_PATTERNS.some((re) => re.test(path))) return { ok: true, skipped: "test-file" };

  const lines = content.split("\n");
  const commentRe = pickCommentRe(path);

  if (!lines[0] || !commentRe.test(lines[0])) {
    return { ok: false, reason: "First line must be a comment header (// or <!-- --> or /* */)" };
  }
  if (!lines[1] || !commentRe.test(lines[1])) {
    return { ok: false, reason: "Second line must be a comment describing what the file does" };
  }
  return { ok: true };
}

function pickCommentRe(path: string): RegExp {
  if (path.endsWith(".md") || path.endsWith(".html")) return /^<!--.*-->$/;
  if (path.endsWith(".css")) return /^\/\*.*\*\/$/;
  if (path.endsWith(".sh")) return /^#.+/;
  return /^\/\/.+/;
}

async function main(): Promise<void> {
  const files = argv.slice(2);
  if (files.length === 0) {
    console.error("usage: lint-file-headers.ts <file...>");
    exit(2);
  }

  let failed = 0;
  for (const file of files) {
    const content = await readFile(file, "utf8").catch(() => "");
    const result = checkFileHeader(file, content);
    if (!result.ok) {
      console.error(`✗ ${file}: ${result.reason}`);
      failed++;
    }
  }
  if (failed > 0) {
    console.error(`\n${failed} file(s) failed Rule 1 (file header). See docs/CONVENTIONS.md.`);
    exit(1);
  }
}

if (import.meta.url === `file://${argv[1]}`) {
  void main();
}
