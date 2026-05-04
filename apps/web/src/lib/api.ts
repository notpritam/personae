// apps/web/src/lib/api.ts
// Tiny fetch wrapper. /api is proxied to localhost:7878 by vite dev server.

const BASE = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
}

export interface AvatarSummary {
  name: string;
  tagline: string;
  created_at: string;
  updated_at: string;
}

export interface AvatarBundle {
  identity: {
    name: string;
    tagline: string;
    timezone: string;
    locale: string;
    created_at: string;
    updated_at: string;
  };
  persona: string;
  voice: string;
  flux: string;
}

export const api = {
  getHealth: (): Promise<{ ok: boolean; version: string }> => req("/health"),
  getConfig: (): Promise<PersonaeConfig> => req("/config"),
  putConfig: (patch: Partial<PersonaeConfig>): Promise<PersonaeConfig> =>
    req("/config", { method: "PUT", body: JSON.stringify(patch) }),
  listAvatars: (): Promise<AvatarSummary[]> => req("/avatars"),
  createAvatar: (input: unknown): Promise<AvatarBundle> =>
    req("/avatars", { method: "POST", body: JSON.stringify(input) }),
  getAvatar: (name: string): Promise<AvatarBundle> => req(`/avatars/${encodeURIComponent(name)}`),
  patchAvatar: (name: string, patch: unknown): Promise<AvatarBundle> =>
    req(`/avatars/${encodeURIComponent(name)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  generateBackstory: (input: {
    name: string;
    tagline: string;
    hint?: string;
  }): Promise<{ backstory: string; family: string; what_they_do_online: string }> =>
    req("/generate/backstory", { method: "POST", body: JSON.stringify(input) }),
  generateBackstoryChat: (input: {
    name: string;
    tagline: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
  }): Promise<{
    message: string;
    draft: { backstory: string; family: string; what_they_do_online: string };
  }> => req("/generate/backstory-chat", { method: "POST", body: JSON.stringify(input) }),
};
