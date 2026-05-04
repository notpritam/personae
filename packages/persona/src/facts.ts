// packages/persona/src/facts.ts
// facts.md schema v2: hand-written parser + renderer + conflict-resolution policy + banlist.

import type {
  Fact,
  FactCategory,
  FactConfidence,
  FactConflict,
  FactDelta,
  FactStatus,
} from "@personae/types";

export const FACTS_SCHEMA_VERSION = 2;

const FACT_CATEGORIES: readonly FactCategory[] = [
  "location",
  "job",
  "family",
  "pets",
  "hobbies",
  "preferences",
] as const;

const FACT_CONFIDENCES: readonly FactConfidence[] = ["stated", "inferred", "low"] as const;

const FACT_MODES: readonly Fact["mode"][] = [
  "volunteered",
  "asked",
  "inferred-then-confirmed",
  "inferred",
  "operator-entered",
] as const;

export const FACT_BANLIST: readonly string[] = Object.freeze([
  "lonely",
  "vulnerable",
  "gullible",
  "willing to pay",
  "naive",
  "alone",
]);

export class FactsParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FactsParseError";
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Parser

interface SubBullets {
  confidence?: FactConfidence;
  source_msg_id?: string;
  added_at?: string;
  evidence?: string;
  mode?: Fact["mode"];
  confirmations?: string[];
  last_validated?: string;
}

function isFactCategory(s: string): s is FactCategory {
  return (FACT_CATEGORIES as readonly string[]).includes(s);
}

function isFactConfidence(s: string): s is FactConfidence {
  return (FACT_CONFIDENCES as readonly string[]).includes(s);
}

function isFactMode(s: string): s is Fact["mode"] {
  return (FACT_MODES as readonly string[]).includes(s);
}

/**
 * Parses a complete facts.md v2 file into a Fact[] in the order they appear.
 * Throws FactsParseError on malformed input. Does NOT enforce banlist.
 */
export function parseFacts(md: string): Fact[] {
  const lines = md.split(/\r?\n/);

  // Line 1: schema header.
  const headerMatch = lines[0]?.match(/^<!--\s*facts\.md\s+schema\s+v(\d+)\s*-->\s*$/);
  if (!headerMatch) {
    throw new FactsParseError("missing or malformed schema header on line 1");
  }
  const version = Number(headerMatch[1]);
  if (version !== FACTS_SCHEMA_VERSION) {
    throw new FactsParseError(`schema version mismatch — expected 2, got ${version}`);
  }

  // Line 2: H1 with handle.
  const h1 = lines[1];
  if (!h1 || !/^#\s+Facts\s+—\s+.+/.test(h1)) {
    throw new FactsParseError("missing or malformed H1 on line 2 (expected '# Facts — <handle>')");
  }

  const facts: Fact[] = [];
  let currentCategory: FactCategory | null = null;
  let i = 2;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const line = raw.trimEnd();
    // Skip blank lines.
    if (line.trim() === "") {
      i++;
      continue;
    }

    // H2 category.
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      const cat = h2[1]!.trim();
      if (!isFactCategory(cat)) {
        throw new FactsParseError(`unknown category '${cat}'`);
      }
      currentCategory = cat;
      i++;
      continue;
    }

    // Top-level bullet — a fact.
    if (line.startsWith("- ")) {
      if (currentCategory === null) {
        throw new FactsParseError("fact bullet outside any '## <category>' section");
      }
      const factResult = parseFactBullet(lines, i, currentCategory);
      facts.push(factResult.fact);
      i = factResult.nextIndex;
      continue;
    }

    throw new FactsParseError(`unexpected line ${i + 1}: ${JSON.stringify(line)}`);
  }

  return facts;
}

interface BulletParseResult {
  fact: Fact;
  nextIndex: number;
}

function parseFactBullet(lines: string[], start: number, k: FactCategory): BulletParseResult {
  const headerLine = (lines[start] ?? "").trimEnd();

  let v: string;
  let status: FactStatus;
  let superseded_by: string | undefined;

  // Active/aging:  - **<v>** [active]   or   - **<v>** [aging]
  const activeMatch = headerLine.match(/^-\s+\*\*(.+?)\*\*\s+\[(active|aging)\]\s*$/);
  // Superseded:    - ~~**<v>**~~ [superseded by <id>]
  const supersededMatch = headerLine.match(/^-\s+~~\*\*(.+?)\*\*~~\s+\[superseded by (.+?)\]\s*$/);

  if (activeMatch) {
    v = activeMatch[1]!;
    status = activeMatch[2] === "aging" ? "aging" : "active";
  } else if (supersededMatch) {
    v = supersededMatch[1]!;
    status = "superseded";
    superseded_by = supersededMatch[2]!.trim();
  } else {
    throw new FactsParseError(`malformed fact bullet: ${JSON.stringify(headerLine)}`);
  }

  // Collect sub-bullets (lines starting with two-or-more spaces then "- ").
  const sub: SubBullets = {};
  let i = start + 1;
  while (i < lines.length) {
    const raw = lines[i] ?? "";
    if (raw.trim() === "") {
      i++;
      continue;
    }
    const subMatch = raw.match(/^\s{2,}-\s+(.+?)\s*$/);
    if (!subMatch) {
      // Either next fact, next category, or unknown — stop sub-bullet collection.
      // But blank-line handling above already consumes blanks. If the next non-blank is a sub-bullet
      // for a NEW fact (top-level "- "), it's actually a new fact. Indentation discriminates.
      if (raw.trimStart().startsWith("- ") || raw.startsWith("##") || raw.startsWith("# ")) {
        break;
      }
      // Unknown content — stop here; outer loop will re-evaluate or throw.
      break;
    }
    parseSubBullet(subMatch[1]!, sub);
    i++;
  }

  // Validate required fields.
  if (!sub.mode) {
    throw new FactsParseError(`fact '${v}' missing required 'mode' sub-bullet`);
  }

  if (status === "active" || status === "aging") {
    if (!sub.confidence) {
      throw new FactsParseError(`active fact '${v}' missing 'confidence' sub-bullet`);
    }
    if (!sub.source_msg_id || !sub.added_at || sub.evidence === undefined) {
      throw new FactsParseError(`active fact '${v}' missing 'first observed' sub-bullet`);
    }
  }

  // Build Fact. Use conditional spread for exactOptionalPropertyTypes.
  const fact: Fact = {
    k,
    v,
    confidence: sub.confidence ?? "stated",
    evidence: sub.evidence ?? "",
    source_msg_id: sub.source_msg_id ?? "",
    added_at: sub.added_at ?? "",
    status,
    confirmations: sub.confirmations ?? [],
    mode: sub.mode,
    ...(superseded_by !== undefined ? { superseded_by } : {}),
    ...(sub.last_validated !== undefined ? { last_validated: sub.last_validated } : {}),
  };

  return { fact, nextIndex: i };
}

function parseSubBullet(content: string, out: SubBullets): void {
  // Split on first colon. Tolerate any whitespace after the colon.
  const colonIdx = content.indexOf(":");
  if (colonIdx === -1) {
    throw new FactsParseError(`malformed sub-bullet (no colon): ${JSON.stringify(content)}`);
  }
  const labelRaw = content.slice(0, colonIdx).trim();
  const valueRaw = content.slice(colonIdx + 1).trim();
  const label = labelRaw.toLowerCase();

  switch (label) {
    case "confidence": {
      if (!isFactConfidence(valueRaw)) {
        throw new FactsParseError(`invalid confidence value: ${JSON.stringify(valueRaw)}`);
      }
      out.confidence = valueRaw;
      return;
    }
    case "first observed": {
      // Format: msg #28 (2026-04-22) — *"my wife is pregnant btw, due july"*
      // Use em-dash (—) as the separator. Capture: id, date, evidence (in quoted italics).
      const m = valueRaw.match(/^(.+?)\s+\((\d{4}-\d{2}-\d{2})\)\s+—\s+\*"(.*)"\*\s*$/);
      if (!m) {
        throw new FactsParseError(`malformed 'first observed' value: ${JSON.stringify(valueRaw)}`);
      }
      out.source_msg_id = m[1]!.trim();
      out.added_at = `${m[2]!}T00:00:00Z`;
      out.evidence = m[3]!;
      return;
    }
    case "mode": {
      // Spec example for superseded: "stated, single mention msg #2" — extract leading token only
      // when it isn't a valid mode literal verbatim. Our renderer always emits a bare mode literal,
      // so the strict path is the literal match; we tolerate leading-comma-prefixed forms by trying
      // the first comma-separated token.
      const candidate = valueRaw.split(",")[0]!.trim();
      if (isFactMode(valueRaw)) {
        out.mode = valueRaw;
      } else if (isFactMode(candidate)) {
        out.mode = candidate;
      } else {
        throw new FactsParseError(`invalid mode value: ${JSON.stringify(valueRaw)}`);
      }
      return;
    }
    case "confirmations": {
      // "msg #34, msg #45, msg #50 (3x)"  →  ["msg #34","msg #45","msg #50"]
      // Strip optional " (Nx)" count suffix anywhere in the string.
      const stripped = valueRaw.replace(/\s*\(\d+x\)\s*$/i, "");
      const parts = stripped
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      out.confirmations = parts;
      return;
    }
    case "last validated": {
      out.last_validated = valueRaw;
      return;
    }
    default: {
      throw new FactsParseError(`unknown sub-bullet label: ${JSON.stringify(labelRaw)}`);
    }
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Renderer

/**
 * Renders Fact[] to the canonical v2 markdown.
 * Round-trip invariant: parseFacts(renderFacts(handle, facts)) yields equivalent facts.
 */
export function renderFacts(personHandle: string, facts: Fact[]): string {
  const out: string[] = [];
  out.push(`<!-- facts.md schema v${FACTS_SCHEMA_VERSION} -->`);
  out.push(`# Facts — ${personHandle}`);
  out.push("");

  // Group by category, preserving first-seen order.
  const grouped = new Map<FactCategory, Fact[]>();
  for (const f of facts) {
    const list = grouped.get(f.k);
    if (list) {
      list.push(f);
    } else {
      grouped.set(f.k, [f]);
    }
  }

  for (const [cat, list] of grouped) {
    out.push(`## ${cat}`);
    out.push("");
    for (const f of list) {
      renderFactBullet(f, out);
      out.push("");
    }
  }

  return out.join("\n");
}

function renderFactBullet(f: Fact, out: string[]): void {
  if (f.status === "superseded") {
    const supersededBy = f.superseded_by ?? "unknown";
    out.push(`- ~~**${f.v}**~~ [superseded by ${supersededBy}]`);
    // Historical sub-bullets MAY be present; emit if available, otherwise just `mode`.
    if (f.confidence && f.evidence !== "" && f.source_msg_id !== "" && f.added_at !== "") {
      out.push(`  - confidence: ${f.confidence}`);
      const dateOnly = isoToDate(f.added_at);
      out.push(`  - first observed: ${f.source_msg_id} (${dateOnly}) — *"${f.evidence}"*`);
    }
    out.push(`  - mode: ${f.mode}`);
    if (f.confirmations.length > 0) {
      out.push(`  - confirmations: ${formatConfirmations(f.confirmations)}`);
    }
    if (f.last_validated) {
      out.push(`  - last validated: ${f.last_validated}`);
    }
    return;
  }

  // active or aging
  const tag = f.status === "aging" ? "aging" : "active";
  out.push(`- **${f.v}** [${tag}]`);
  out.push(`  - confidence: ${f.confidence}`);
  const dateOnly = isoToDate(f.added_at);
  out.push(`  - first observed: ${f.source_msg_id} (${dateOnly}) — *"${f.evidence}"*`);
  out.push(`  - mode: ${f.mode}`);
  if (f.confirmations.length > 0) {
    out.push(`  - confirmations: ${formatConfirmations(f.confirmations)}`);
  }
  if (f.last_validated) {
    out.push(`  - last validated: ${f.last_validated}`);
  }
}

function isoToDate(iso: string): string {
  // "2026-04-22T00:00:00Z" → "2026-04-22". Tolerate a bare date too.
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : iso;
}

function formatConfirmations(ids: string[]): string {
  if (ids.length <= 1) return ids.join(", ");
  return `${ids.join(", ")} (${ids.length}x)`;
}

// ──────────────────────────────────────────────────────────────────────────
// Conflict policy + banlist

/**
 * Resolves incoming facts against existing facts and returns a FactDelta.
 *
 * Rules (Memory sub-spec § 7.1):
 *   - Banlist (case-insensitive substring on incoming.v) runs FIRST → drop + conflicts entry.
 *   - For each incoming, find most-recent existing with same `k`:
 *       - same `v` (case-insensitive, trimmed) → confirmation; no_op++. (Confirmations on existing
 *         facts are owned by T9 validator via direct file mutation — applyConflictPolicy keeps
 *         its job narrow: new-vs-existing conflict adjudication only.)
 *       - different `v` → apply confidence-based rules.
 *
 * Confirmations are not represented in FactDelta v1; the validator (T9) handles them via direct
 * file mutation.
 */
export function applyConflictPolicy(existing: Fact[], incoming: Fact[]): FactDelta {
  const delta: FactDelta = {
    add: [],
    supersede: [],
    no_op: 0,
    conflicts: [],
  };

  for (const inc of incoming) {
    // 1. Banlist gate.
    if (violatesBanlist(inc.v)) {
      delta.no_op += 1;
      delta.conflicts.push({
        k: inc.k,
        existing_v: "",
        existing_msg_id: "",
        incoming_v: inc.v,
        incoming_msg_id: inc.source_msg_id,
        rule: "banlist",
      });
      continue;
    }

    // 2. Find most-recent active existing with same k.
    const candidate = mostRecentActiveByCategory(existing, inc.k);

    if (!candidate) {
      // No comparable existing — accept.
      delta.add.push(inc);
      continue;
    }

    const sameValue = candidate.v.trim().toLowerCase() === inc.v.trim().toLowerCase();
    if (sameValue) {
      // Confirmation. Validator (T9) handles confirmation list mutation.
      delta.no_op += 1;
      continue;
    }

    // 3. Confidence-based contradiction resolution.
    if (inc.confidence === "low") {
      delta.no_op += 1;
      continue;
    }

    if (candidate.confidence === "stated" && inc.confidence === "stated") {
      delta.no_op += 1;
      delta.conflicts.push({
        k: inc.k,
        existing_v: candidate.v,
        existing_msg_id: candidate.source_msg_id,
        incoming_v: inc.v,
        incoming_msg_id: inc.source_msg_id,
        rule: "stated-vs-stated",
      });
      continue;
    }

    if (candidate.confidence === "stated" && inc.confidence === "inferred") {
      delta.no_op += 1;
      continue;
    }

    if (candidate.confidence === "inferred" && inc.confidence === "stated") {
      delta.add.push(inc);
      delta.supersede.push({
        fact_key: factKey(candidate),
        superseded_by: inc.source_msg_id,
      });
      continue;
    }

    if (candidate.confidence === "inferred" && inc.confidence === "inferred") {
      if (Date.parse(inc.added_at) > Date.parse(candidate.added_at)) {
        delta.add.push(inc);
        delta.supersede.push({
          fact_key: factKey(candidate),
          superseded_by: inc.source_msg_id,
        });
      } else {
        delta.no_op += 1;
      }
      continue;
    }

    // Existing.confidence === "low": treat as accept-new (low is weak; new info wins).
    delta.add.push(inc);
    delta.supersede.push({
      fact_key: factKey(candidate),
      superseded_by: inc.source_msg_id,
    });
  }

  return delta;
}

function violatesBanlist(v: string): boolean {
  const lower = v.toLowerCase();
  for (const term of FACT_BANLIST) {
    if (lower.includes(term)) return true;
  }
  return false;
}

function factKey(f: Fact): string {
  return `${f.k}:${f.v.trim().toLowerCase()}`;
}

function mostRecentActiveByCategory(facts: Fact[], k: FactCategory): Fact | null {
  let best: Fact | null = null;
  for (const f of facts) {
    if (f.k !== k) continue;
    if (f.status === "superseded") continue;
    if (best === null || Date.parse(f.added_at) > Date.parse(best.added_at)) {
      best = f;
    }
  }
  return best;
}
