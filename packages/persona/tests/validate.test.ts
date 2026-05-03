// packages/persona/tests/validate.test.ts
// Validates persona/voice/flux input schemas via zod.

import { describe, expect, it } from "vitest";
import { validatePersonaInput, validateVoiceRules, validateFluxConfig } from "../src/validate.js";

describe("validatePersonaInput", () => {
  it("accepts a complete valid input", () => {
    const input = {
      name: "Maya",
      tagline: "psych dropout",
      born: "March 2004, Tampa FL",
      forbidden_topics: ["politics", "weight"],
    };
    const result = validatePersonaInput(input);
    expect(result.success).toBe(true);
  });

  it("rejects missing name", () => {
    const result = validatePersonaInput({ tagline: "x", born: "2024", forbidden_topics: [] });
    expect(result.success).toBe(false);
  });

  it("rejects empty forbidden_topics", () => {
    const result = validatePersonaInput({
      name: "M",
      tagline: "x",
      born: "2024",
      forbidden_topics: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("validateVoiceRules", () => {
  it("accepts schema_version + casing", () => {
    expect(validateVoiceRules({ schema_version: 1, casing: "lowercase" }).success).toBe(true);
  });

  it("rejects bad casing value", () => {
    expect(validateVoiceRules({ schema_version: 1, casing: "weird" }).success).toBe(false);
  });

  it("rejects schema_version 0", () => {
    expect(validateVoiceRules({ schema_version: 0 }).success).toBe(false);
  });
});

describe("validateFluxConfig", () => {
  it("accepts a setting with seedRange", () => {
    const cfg = {
      schema_version: 1,
      descriptors: ["x"],
      settings: { kitchen_2am: { promptTemplate: "x", seedRange: [100, 200] } },
      lora_path: null,
    };
    expect(validateFluxConfig(cfg).success).toBe(true);
  });

  it("rejects seedRange where max < min", () => {
    const cfg = {
      schema_version: 1,
      descriptors: ["x"],
      settings: { kitchen_2am: { promptTemplate: "x", seedRange: [200, 100] } },
      lora_path: null,
    };
    expect(validateFluxConfig(cfg).success).toBe(false);
  });
});
