// packages/persona/tests/facts.test.ts
// Tests for facts.md v2 parser, renderer, conflict policy, and banlist.

import { describe, expect, it } from "vitest";
import type { Fact, FactDelta } from "@personae/types";

const HEADER = "<!-- facts.md schema v2 -->";

function makeFact(overrides: Partial<Fact> = {}): Fact {
  return {
    k: "job",
    v: "software engineer",
    confidence: "stated",
    evidence: "I work as a software engineer",
    source_msg_id: "msg #10",
    added_at: "2026-04-22T00:00:00Z",
    status: "active",
    confirmations: [],
    mode: "volunteered",
    ...overrides,
  };
}

describe("parseFacts", () => {
  it("parses a single active fact", async () => {
    const { parseFacts } = await import("../src/facts.js");
    const md = [
      HEADER,
      "# Facts — @user447",
      "",
      "## family",
      "",
      "- **wife pregnant, due July** [active]",
      "  - confidence: stated",
      '  - first observed: msg #28 (2026-04-22) — *"my wife is pregnant btw, due july"*',
      "  - mode: volunteered",
      "  - confirmations: msg #34, msg #45, msg #50 (3x)",
      "  - last validated: 2026-05-02T14:00Z",
      "",
    ].join("\n");
    const facts = parseFacts(md);
    expect(facts).toHaveLength(1);
    const f = facts[0]!;
    expect(f.k).toBe("family");
    expect(f.v).toBe("wife pregnant, due July");
    expect(f.confidence).toBe("stated");
    expect(f.status).toBe("active");
    expect(f.evidence).toBe("my wife is pregnant btw, due july");
    expect(f.source_msg_id).toBe("msg #28");
    expect(f.added_at).toBe("2026-04-22T00:00:00Z");
    expect(f.mode).toBe("volunteered");
    expect(f.confirmations).toEqual(["msg #34", "msg #45", "msg #50"]);
    expect(f.last_validated).toBe("2026-05-02T14:00Z");
  });

  it("parses a superseded fact", async () => {
    const { parseFacts } = await import("../src/facts.js");
    const md = [
      HEADER,
      "# Facts — @user447",
      "",
      "## family",
      "",
      "- ~~**single, no kids**~~ [superseded by msg #28]",
      "  - mode: volunteered",
      "",
    ].join("\n");
    const facts = parseFacts(md);
    expect(facts).toHaveLength(1);
    const f = facts[0]!;
    expect(f.status).toBe("superseded");
    expect(f.superseded_by).toBe("msg #28");
    expect(f.v).toBe("single, no kids");
    expect(f.mode).toBe("volunteered");
  });

  it("throws on schema-version mismatch", async () => {
    const { parseFacts, FactsParseError } = await import("../src/facts.js");
    const md = ["<!-- facts.md schema v3 -->", "# Facts — @x", ""].join("\n");
    expect(() => parseFacts(md)).toThrow(FactsParseError);
  });

  it("throws on unknown category", async () => {
    const { parseFacts, FactsParseError } = await import("../src/facts.js");
    const md = [
      HEADER,
      "# Facts — @x",
      "",
      "## romance",
      "",
      "- **likes flowers** [active]",
      "  - confidence: stated",
      '  - first observed: msg #1 (2026-01-01) — *"I love flowers"*',
      "  - mode: volunteered",
      "",
    ].join("\n");
    expect(() => parseFacts(md)).toThrow(FactsParseError);
  });

  it("throws on missing required sub-bullet", async () => {
    const { parseFacts, FactsParseError } = await import("../src/facts.js");
    const md = [
      HEADER,
      "# Facts — @x",
      "",
      "## job",
      "",
      "- **engineer** [active]",
      "  - confidence: stated",
      '  - first observed: msg #1 (2026-01-01) — *"I am an engineer"*',
      "",
    ].join("\n");
    expect(() => parseFacts(md)).toThrow(FactsParseError);
  });
});

describe("renderFacts", () => {
  it("round-trips", async () => {
    const { renderFacts, parseFacts } = await import("../src/facts.js");
    const facts: Fact[] = [
      makeFact({
        k: "family",
        v: "wife pregnant",
        evidence: "my wife is pregnant",
        source_msg_id: "msg #28",
        added_at: "2026-04-22T00:00:00Z",
        confirmations: ["msg #34", "msg #45"],
        last_validated: "2026-05-02T14:00Z",
      }),
      makeFact({
        k: "job",
        v: "software engineer",
        evidence: "I work as an engineer",
        source_msg_id: "msg #10",
        added_at: "2026-04-20T00:00:00Z",
      }),
      makeFact({
        k: "family",
        v: "single, no kids",
        confidence: "stated",
        evidence: "single",
        source_msg_id: "msg #2",
        added_at: "2026-01-01T00:00:00Z",
        status: "superseded",
        superseded_by: "msg #28",
        mode: "volunteered",
      }),
    ];
    const md = renderFacts("@user447", facts);
    const parsed = parseFacts(md);
    expect(parsed).toHaveLength(facts.length);
    // Renderer groups by category, so compare by (k, source_msg_id) rather than positional.
    const byKey = (f: Fact) => `${f.k}::${f.source_msg_id}::${f.v}`;
    const sortedIn = [...facts].sort((a, b) => byKey(a).localeCompare(byKey(b)));
    const sortedOut = [...parsed].sort((a, b) => byKey(a).localeCompare(byKey(b)));
    for (let i = 0; i < sortedIn.length; i++) {
      const a = sortedIn[i]!;
      const b = sortedOut[i]!;
      expect(b.k).toBe(a.k);
      expect(b.v).toBe(a.v);
      expect(b.status).toBe(a.status);
      expect(b.mode).toBe(a.mode);
      if (a.status !== "superseded") {
        expect(b.confidence).toBe(a.confidence);
        expect(b.evidence).toBe(a.evidence);
        expect(b.source_msg_id).toBe(a.source_msg_id);
        expect(b.added_at).toBe(a.added_at);
        expect(b.confirmations).toEqual(a.confirmations);
      }
      if (a.last_validated) expect(b.last_validated).toBe(a.last_validated);
      if (a.superseded_by) expect(b.superseded_by).toBe(a.superseded_by);
    }
  });

  it("groups by category", async () => {
    const { renderFacts } = await import("../src/facts.js");
    const facts: Fact[] = [
      makeFact({ k: "job", v: "engineer", source_msg_id: "msg #1" }),
      makeFact({ k: "family", v: "married", source_msg_id: "msg #2" }),
      makeFact({ k: "job", v: "in SF", source_msg_id: "msg #3" }),
    ];
    const md = renderFacts("@u", facts);
    const jobMatches = md.match(/^## job$/gm);
    const familyMatches = md.match(/^## family$/gm);
    expect(jobMatches).toHaveLength(1);
    expect(familyMatches).toHaveLength(1);
  });

  it("renders empty facts list", async () => {
    const { renderFacts, parseFacts } = await import("../src/facts.js");
    const md = renderFacts("@u", []);
    expect(parseFacts(md)).toEqual([]);
  });
});

describe("applyConflictPolicy", () => {
  it("same-(k,v) yields no_op increment", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [makeFact({ k: "job", v: "engineer", source_msg_id: "msg #1" })];
    const incoming: Fact[] = [makeFact({ k: "job", v: "engineer", source_msg_id: "msg #5" })];
    const delta: FactDelta = applyConflictPolicy(existing, incoming);
    expect(delta.no_op).toBe(1);
    expect(delta.add).toEqual([]);
    expect(delta.supersede).toEqual([]);
    expect(delta.conflicts).toEqual([]);
  });

  it("stated vs stated yields conflicts entry", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [
      makeFact({
        k: "job",
        v: "engineer",
        confidence: "stated",
        source_msg_id: "msg #1",
      }),
    ];
    const incoming: Fact[] = [
      makeFact({
        k: "job",
        v: "doctor",
        confidence: "stated",
        source_msg_id: "msg #5",
      }),
    ];
    const delta = applyConflictPolicy(existing, incoming);
    expect(delta.no_op).toBe(1);
    expect(delta.add).toEqual([]);
    expect(delta.supersede).toEqual([]);
    expect(delta.conflicts).toHaveLength(1);
    expect(delta.conflicts[0]!.rule).toBe("stated-vs-stated");
    expect(delta.conflicts[0]!.existing_v).toBe("engineer");
    expect(delta.conflicts[0]!.incoming_v).toBe("doctor");
  });

  it("stated vs inferred drops new", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [
      makeFact({ k: "job", v: "engineer", confidence: "stated", source_msg_id: "msg #1" }),
    ];
    const incoming: Fact[] = [
      makeFact({ k: "job", v: "doctor", confidence: "inferred", source_msg_id: "msg #5" }),
    ];
    const delta = applyConflictPolicy(existing, incoming);
    expect(delta.no_op).toBe(1);
    expect(delta.add).toEqual([]);
    expect(delta.supersede).toEqual([]);
  });

  it("inferred vs stated supersedes", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [
      makeFact({ k: "job", v: "Engineer", confidence: "inferred", source_msg_id: "msg #1" }),
    ];
    const incoming: Fact[] = [
      makeFact({ k: "job", v: "doctor", confidence: "stated", source_msg_id: "msg #5" }),
    ];
    const delta = applyConflictPolicy(existing, incoming);
    expect(delta.add).toHaveLength(1);
    expect(delta.add[0]!.v).toBe("doctor");
    expect(delta.supersede).toHaveLength(1);
    expect(delta.supersede[0]!.fact_key).toBe("job:engineer");
    expect(delta.supersede[0]!.superseded_by).toBe("msg #5");
  });

  it("inferred vs inferred — newer wins", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const older = makeFact({
      k: "job",
      v: "engineer",
      confidence: "inferred",
      added_at: "2026-01-01T00:00:00Z",
      source_msg_id: "msg #1",
    });
    const newer = makeFact({
      k: "job",
      v: "doctor",
      confidence: "inferred",
      added_at: "2026-04-01T00:00:00Z",
      source_msg_id: "msg #5",
    });
    let delta = applyConflictPolicy([older], [newer]);
    expect(delta.add).toHaveLength(1);
    expect(delta.supersede).toHaveLength(1);
    expect(delta.supersede[0]!.fact_key).toBe("job:engineer");

    delta = applyConflictPolicy([newer], [older]);
    expect(delta.add).toEqual([]);
    expect(delta.supersede).toEqual([]);
    expect(delta.no_op).toBe(1);
  });

  it("low incoming always dropped", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [
      makeFact({ k: "job", v: "engineer", confidence: "stated", source_msg_id: "msg #1" }),
    ];
    const incoming: Fact[] = [
      makeFact({ k: "job", v: "doctor", confidence: "low", source_msg_id: "msg #5" }),
    ];
    const delta = applyConflictPolicy(existing, incoming);
    expect(delta.no_op).toBe(1);
    expect(delta.add).toEqual([]);
    expect(delta.supersede).toEqual([]);
  });

  it("banlist drops incoming", async () => {
    const { applyConflictPolicy } = await import("../src/facts.js");
    const existing: Fact[] = [];
    const incoming: Fact[] = [
      makeFact({
        k: "preferences",
        v: "feels Lonely at night",
        confidence: "stated",
        source_msg_id: "msg #5",
      }),
    ];
    const delta = applyConflictPolicy(existing, incoming);
    expect(delta.no_op).toBe(1);
    expect(delta.add).toEqual([]);
    expect(delta.conflicts).toHaveLength(1);
    expect(delta.conflicts[0]!.rule).toBe("banlist");
  });
});
