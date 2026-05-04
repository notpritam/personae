// packages/types/src/facts.ts
// Fact records on people/<person_id>/facts.md (schema v2 with provenance).

export type FactCategory = "location" | "job" | "family" | "pets" | "hobbies" | "preferences";
export type FactConfidence = "stated" | "inferred" | "low";
export type FactStatus = "active" | "superseded" | "aging";

export interface Fact {
  k: FactCategory;
  v: string; // 1-200 chars
  confidence: FactConfidence;
  evidence: string; // quoted message text (or operator-typed reason if manually entered)
  source_msg_id: string; // "operator:<ts>" if manually entered
  added_at: string;
  status: FactStatus;
  superseded_by?: string; // msg id (or operator action id)
  confirmations: string[]; // additional msg ids that confirmed this fact
  last_validated?: string;
  mode: "volunteered" | "asked" | "inferred-then-confirmed" | "inferred" | "operator-entered";
}

export interface FactConflict {
  k: FactCategory;
  existing_v: string;
  existing_msg_id: string;
  incoming_v: string;
  incoming_msg_id: string;
  rule: "stated-vs-stated" | "banlist";
}

export interface FactDelta {
  add: Fact[];
  supersede: { fact_key: string; superseded_by: string }[];
  no_op: number;
  conflicts: FactConflict[];
}
