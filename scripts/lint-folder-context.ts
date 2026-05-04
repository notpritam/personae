// scripts/lint-folder-context.ts
// Custom lint check enforcing Rule 2 of CONVENTIONS.md (every folder has context.md).

import { argv, exit } from "node:process";
import { execSync } from "node:child_process";
import { dirname } from "node:path";

const ALLOWLIST_PATTERNS: RegExp[] = [
  /^node_modules\//,
  /^dist\//,
  /^build\//,
  /^out\//,
  /^\.vite\//,
  /^\.git\//,
  /^\.husky\//,
  /^\.vscode\//,
  /^\.idea\//,
  /^\.superpowers\//,
  /^coverage\//,
  /^\.nyc_output\//,
];

const isAllowlisted = (p: string): boolean => ALLOWLIST_PATTERNS.some((re) => re.test(p));

export function findMissingContext(tree: string[]): string[] {
  const folders = new Set<string>();
  const haveContext = new Set<string>();

  for (const path of tree) {
    if (isAllowlisted(path)) continue;
    const dir = dirname(path) === "." ? "." : dirname(path);
    folders.add(dir);
    if (path.endsWith("/context.md") || path === "context.md") {
      haveContext.add(dir);
    }
  }

  return [...folders].filter((f) => !haveContext.has(f)).sort();
}

async function main(): Promise<void> {
  // Use git ls-files to get the canonical tree (respects .gitignore)
  const lsFiles = execSync("git ls-files", { encoding: "utf8" }).trim().split("\n");
  const missing = findMissingContext(lsFiles);
  if (missing.length > 0) {
    console.error(`Missing context.md in ${missing.length} folder(s):`);
    for (const f of missing) console.error(`  ✗ ${f}`);
    console.error("\nSee docs/CONVENTIONS.md (Rule 2).");
    exit(1);
  }
}

if (import.meta.url === `file://${argv[1]}`) {
  void main();
}
