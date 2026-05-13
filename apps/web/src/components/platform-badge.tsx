// apps/web/src/components/platform-badge.tsx
// Tiny pill that color-codes a social platform for use in lists / filters.

import type { ReactElement } from "react";
import type { Platform } from "../lib/api.js";

const STYLES: Record<Platform, { bg: string; fg: string; label: string }> = {
  instagram: { bg: "bg-pink-100", fg: "text-pink-700", label: "Instagram" },
  facebook: { bg: "bg-blue-100", fg: "text-blue-700", label: "Facebook" },
  whatsapp: { bg: "bg-green-100", fg: "text-green-700", label: "WhatsApp" },
  x: { bg: "bg-gray-200", fg: "text-gray-900", label: "X" },
  tiktok: { bg: "bg-zinc-100", fg: "text-zinc-900", label: "TikTok" },
  youtube: { bg: "bg-red-100", fg: "text-red-700", label: "YouTube" },
  linkedin: { bg: "bg-sky-100", fg: "text-sky-700", label: "LinkedIn" },
};

export function PlatformBadge({ platform }: { platform: Platform }): ReactElement {
  const s = STYLES[platform];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${s.bg} ${s.fg}`}>
      {s.label}
    </span>
  );
}
