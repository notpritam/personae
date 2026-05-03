// packages/types/src/persona.ts
// Type definitions for an avatar's persona authoring inputs.

export interface PersonaInput {
  name: string;
  tagline: string;
  born: string;
  family?: string;
  what_they_do_online?: string;
  forbidden_topics: string[];
}

export interface IdentityJson {
  name: string;
  tagline: string;
  timezone: string;
  locale: string;
  created_at: string;
  updated_at: string;
}
