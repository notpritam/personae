// scripts/lint-file-headers.test.ts
// Tests for the file-header lint script — verifies Rule 1 of CONVENTIONS.md.

import { describe, expect, it } from "vitest";
import { checkFileHeader } from "./lint-file-headers.js";

describe("checkFileHeader", () => {
  it("passes when file starts with 2-line // comment header", () => {
    const content = `// path/to/file.ts\n// Does the thing.\n\nexport const x = 1;\n`;
    expect(checkFileHeader("path/to/file.ts", content)).toEqual({ ok: true });
  });

  it("passes when file starts with 2-line <!-- --> markdown header", () => {
    const content = `<!-- path/to/doc.md -->\n<!-- Explains the thing. -->\n\n# Doc\n`;
    expect(checkFileHeader("path/to/doc.md", content)).toEqual({ ok: true });
  });

  it("passes when html file starts with 2-line <!-- --> header", () => {
    const content = `<!-- path/to/page.html -->\n<!-- Renders the thing. -->\n\n<!doctype html>\n`;
    expect(checkFileHeader("path/to/page.html", content)).toEqual({ ok: true });
  });

  it("passes when css file starts with 2-line /* */ header", () => {
    const content = `/* path/to/styles.css */\n/* Styles the thing. */\n\nbody { margin: 0; }\n`;
    expect(checkFileHeader("path/to/styles.css", content)).toEqual({ ok: true });
  });

  it("passes when shell script starts with shebang then # comment header", () => {
    const content = `#!/usr/bin/env bash\n# path/to/script.sh\n# Does the thing.\n\nset -e\n`;
    expect(checkFileHeader("path/to/script.sh", content)).toEqual({ ok: true });
  });

  it("fails when shell script second line is not a # comment", () => {
    const content = `#!/usr/bin/env bash\n\nset -e\n`;
    const result = checkFileHeader("path/to/script.sh", content);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Second line must be a comment");
  });

  it("fails when first line is not a header comment", () => {
    const content = `export const x = 1;\n`;
    const result = checkFileHeader("path/to/file.ts", content);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("First line must be a comment");
  });

  it("fails when only one comment line exists", () => {
    const content = `// path/to/file.ts\n\nexport const x = 1;\n`;
    const result = checkFileHeader("path/to/file.ts", content);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Second line must be a comment");
  });

  it("ignores allowlisted file types", () => {
    const result = checkFileHeader("foo.test.ts", `export const x = 1;\n`);
    expect(result).toEqual({ ok: true, skipped: "test-file" });
  });
});
