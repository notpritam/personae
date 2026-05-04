// packages/persona/tests/atomic-write.test.ts
// Atomic write helper tests — temp file + rename pattern.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { atomicWrite } from "../src/atomic-write.js";

describe("atomicWrite", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "personae-aw-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes content to the target path", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "hello");
    expect(readFileSync(target, "utf8")).toBe("hello");
  });

  it("overwrites existing files atomically", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "first");
    await atomicWrite(target, "second");
    expect(readFileSync(target, "utf8")).toBe("second");
  });

  it("does not leave .tmp files behind on success", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "hello");
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(dir)).toEqual(["out.txt"]);
  });
});
