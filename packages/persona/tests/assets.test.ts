// packages/persona/tests/assets.test.ts
// Tests for image library CRUD.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-assets-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

// Tiny 1x1 PNG. Bytes are valid for our mime check.
const ONE_PX_PNG = Buffer.from(
  "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFFFF3F0005FE02FED4F6E2D40000000049454E44AE426082",
  "hex",
);

describe("assets", () => {
  it("adds an asset with prefixed id and writes file to disk", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addAsset, listAssets } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const a = await addAsset("M", {
      originalFilename: "selfie.png",
      mimeType: "image/png",
      bytes: ONE_PX_PNG,
      category: "face",
    });
    expect(a.id).toMatch(/^ast_/);
    expect(a.byte_size).toBe(ONE_PX_PNG.length);
    expect(a.filename).toMatch(/\.png$/);
    expect(existsSync(join(dir, "avatars/M/assets", a.filename))).toBe(true);
    expect(await listAssets("M")).toHaveLength(1);
  });

  it("rejects unsupported mime type", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addAsset } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(
      addAsset("M", {
        originalFilename: "x.gif",
        // @ts-expect-error invalid mime
        mimeType: "image/gif",
        bytes: Buffer.from("x"),
        category: "face",
      }),
    ).rejects.toThrow();
  });

  it("rejects files over 5MB", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addAsset } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(
      addAsset("M", {
        originalFilename: "huge.png",
        mimeType: "image/png",
        bytes: Buffer.alloc(5 * 1024 * 1024 + 1),
        category: "face",
      }),
    ).rejects.toThrow(/5/);
  });

  it("deletes an asset (file + index entry)", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addAsset, deleteAsset, listAssets } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const a = await addAsset("M", {
      originalFilename: "x.png",
      mimeType: "image/png",
      bytes: ONE_PX_PNG,
      category: "face",
    });
    await deleteAsset("M", a.id);
    expect(existsSync(join(dir, "avatars/M/assets", a.filename))).toBe(false);
    expect(await listAssets("M")).toEqual([]);
  });

  it("throws on delete of non-existent id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { deleteAsset } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(deleteAsset("M", "ast_nope")).rejects.toThrow();
  });

  it("getAssetBytes returns the file bytes for serving", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addAsset, getAssetBytes } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const a = await addAsset("M", {
      originalFilename: "x.png",
      mimeType: "image/png",
      bytes: ONE_PX_PNG,
      category: "face",
    });
    const result = await getAssetBytes("M", a.id);
    expect(result).not.toBeNull();
    expect(result?.bytes.equals(ONE_PX_PNG)).toBe(true);
    expect(result?.mimeType).toBe("image/png");
  });

  it("getAssetBytes returns null for missing id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { getAssetBytes } = await import("../src/assets.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    expect(await getAssetBytes("M", "ast_nope")).toBeNull();
  });
});
