// packages/persona/tests/workspace.test.ts
// Tests for workspace path helpers.

import { describe, it, expect } from "vitest";
import { extensionSecretPath } from "../src/workspace.js";

describe("extensionSecretPath", () => {
  it("returns a path matching /extension_secret$/", () => {
    expect(extensionSecretPath()).toMatch(/extension_secret$/);
  });
});
