// packages/types/src/voice.ts
// VoiceRules schema; mirrors the YAML frontmatter in voice.md.

export interface VoiceRules {
  schema_version: number;
  voice_id?: string;
  casing?: "lowercase" | "any";
  punctuation?: { no_period?: boolean; no_semicolon?: boolean; no_question_mark?: boolean };
  emoji?: { max_per_message?: number; allowed?: string[]; banned?: string[] };
  banned_phrases?: string[];
  catchphrases?: Array<{ phrase: string; max_per_day?: number; unrestricted?: boolean }>;
  length?: { max_chars?: number; min_chars?: number; max_sentences?: number };
}

export interface VoiceRulesViolation {
  rule: string;
  reason: string;
  offending?: string;
}
