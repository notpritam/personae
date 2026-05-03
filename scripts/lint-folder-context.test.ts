// scripts/lint-folder-context.test.ts
// Tests for the folder-context lint script — verifies Rule 2 of CONVENTIONS.md.

import { describe, expect, it } from "vitest";
import { findMissingContext } from "./lint-folder-context.js";

describe("findMissingContext", () => {
  it("returns empty when all folders have context.md", () => {
    const tree = ["src/context.md", "src/index.ts", "src/lib/context.md", "src/lib/foo.ts"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("flags a folder that contains files but no context.md", () => {
    const tree = ["src/context.md", "src/lib/foo.ts"]; // src/lib has no context.md
    expect(findMissingContext(tree)).toEqual(["src/lib"]);
  });

  it("ignores allowlisted folders", () => {
    const tree = ["node_modules/x/y.ts", "dist/a.js", ".git/HEAD"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("considers root folder when files at root", () => {
    const tree = ["context.md", "package.json"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("flags root if no root context.md and there are non-allowlisted files", () => {
    const tree = ["random.ts"];
    expect(findMissingContext(tree)).toEqual(["."]);
  });
});
