// packages/persona/src/templates.ts
// Default starter content for new avatars. Operator can edit anything.

import type { PersonaInput, IdentityJson } from "@personae/types";

export function defaultPersonaMarkdown(input: PersonaInput): string {
  return `<!-- persona.md schema v1 -->
<!-- Avatar persona authored by operator. Edit the OPERATOR block freely; AUTO block is regenerated. -->

<!-- BEGIN AUTO -->

_no flagged entries — toggle 'include in persona.md' on events or memory to populate this block_

<!-- END AUTO -->

<!-- BEGIN OPERATOR -->
# ${input.name}

**Tagline:** ${input.tagline}

## Backstory

Born ${input.born}.${input.family !== undefined ? ` Family: ${input.family}` : ""}${input.what_they_do_online !== undefined ? ` Currently: ${input.what_they_do_online}` : ""}

## Forbidden topics

${input.forbidden_topics.map((t) => `- ${t}`).join("\n")}
<!-- END OPERATOR -->
`;
}

export function defaultVoiceMarkdown(): string {
  return `---
schema_version: 1
casing: lowercase
punctuation:
  no_period: true
  no_semicolon: true
emoji:
  max_per_message: 3
banned_phrases:
  - lol
catchphrases: []
length:
  max_chars: 500
---

<!-- voice.md schema v1 -->
<!-- Voice rules for the avatar. Frontmatter is the machine-readable source of truth. -->

# Voice rules

(Free-form narrative for operator reference. Editable. Frontmatter above is what the enforcer reads.)
`;
}

export function defaultFluxMarkdown(): string {
  return `---
schema_version: 1
descriptors:
  - "describe the avatar's appearance here"
  - "be specific — eye color, hair, skin, height, distinguishing marks"
settings:
  bedroom_warm:
    promptTemplate: "in bed, warm sunset light, cozy aesthetic"
    seedRange: [800, 900]
  bathroom_cool:
    promptTemplate: "post-shower mirror selfie, cool morning light"
    seedRange: [1200, 1300]
  kitchen_2am:
    promptTemplate: "kitchen at 2am, yellow overhead light, hoodie, no makeup"
    seedRange: [2400, 2500]
lora_path: null
---

<!-- flux.md schema v1 -->
<!-- Image generation config for the avatar. -->

# Face / appearance

(Edit the descriptors and settings above. lora_path remains null until the operator runs LoRA training.)
`;
}

export function defaultIdentityJson(input: PersonaInput, timezone: string, locale: string): IdentityJson {
  const now = new Date().toISOString();
  return {
    name: input.name,
    tagline: input.tagline,
    timezone,
    locale,
    created_at: now,
    updated_at: now,
  };
}
