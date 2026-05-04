// packages/types/src/flux.ts
// FluxConfig schema; mirrors flux.md frontmatter for image generation.

export interface FluxSetting {
  promptTemplate: string;
  seedRange: [number, number];
}

export interface FluxConfig {
  schema_version: number;
  descriptors: string[];
  settings: Record<string, FluxSetting>;
  lora_path: string | null;
}
