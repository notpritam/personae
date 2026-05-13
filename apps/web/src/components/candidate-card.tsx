// apps/web/src/components/candidate-card.tsx
// One of N candidate replies. Shows the lens chip + reply text + an optional
// expandable prompt drawer + a "Pick this" button. Shared between the
// playground (training mode) and approvals queue (real DMs awaiting review).
//
// Lens colours are kept in one place so both surfaces match visually.

import { memo, type ReactElement } from "react";
import { cn } from "../lib/cn.js";

export type LensName = "direct" | "curious" | "warm" | "playful" | "extra_concise";

export interface ReplyCandidate {
  lens: LensName | string;
  text: string;
  prompt: string;
  error?: string;
}

export const LENS_LABEL: Record<LensName, string> = {
  direct: "Direct",
  curious: "Curious",
  warm: "Warm",
  playful: "Playful",
  extra_concise: "Extra concise",
};

export const LENS_COLOR: Record<LensName, string> = {
  direct: "border-slate-400 bg-slate-50",
  curious: "border-amber-400 bg-amber-50",
  warm: "border-rose-400 bg-rose-50",
  playful: "border-violet-400 bg-violet-50",
  extra_concise: "border-emerald-400 bg-emerald-50",
};

const FALLBACK_LABEL = "Other";
const FALLBACK_COLOR = "border-gray-400 bg-gray-50";

function labelFor(lens: string): string {
  if (lens in LENS_LABEL) return LENS_LABEL[lens as LensName];
  return lens.charAt(0).toUpperCase() + lens.slice(1).replaceAll("_", " ") || FALLBACK_LABEL;
}

function colorFor(lens: string): string {
  if (lens in LENS_COLOR) return LENS_COLOR[lens as LensName];
  return FALLBACK_COLOR;
}

interface CandidateCardProps {
  candidate: ReplyCandidate;
  showPrompt: boolean;
  onTogglePrompt: () => void;
  onPick: () => void;
  picking: boolean;
  disabled?: boolean;
  pickLabel?: string;
}

function CandidateCardImpl({
  candidate,
  showPrompt,
  onTogglePrompt,
  onPick,
  picking,
  disabled = false,
  pickLabel = "Pick this",
}: CandidateCardProps): ReactElement {
  const hasError = candidate.error !== undefined;
  return (
    <div
      className={cn(
        "rounded-xl border-2 p-3 flex flex-col gap-2 transition-shadow",
        colorFor(candidate.lens),
        disabled && "opacity-50",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-600">
          {labelFor(candidate.lens)}
        </span>
        <button
          onClick={onTogglePrompt}
          className="text-[10px] text-gray-500 hover:text-gray-800 underline underline-offset-2"
        >
          {showPrompt ? "hide prompt" : "view prompt"}
        </button>
      </div>
      <div className="text-sm text-gray-900 whitespace-pre-wrap min-h-[2.5rem]">
        {hasError ? (
          <span className="text-red-600 italic text-xs">error: {candidate.error}</span>
        ) : (
          candidate.text
        )}
      </div>
      {showPrompt && (
        <pre className="mt-1 p-2 bg-gray-900 text-gray-100 text-[10px] rounded overflow-x-auto whitespace-pre-wrap font-mono max-h-64 overflow-y-auto">
          {candidate.prompt}
        </pre>
      )}
      <button
        onClick={onPick}
        disabled={hasError || picking || disabled}
        className="self-end text-xs px-3 py-1.5 bg-gray-900 text-white rounded hover:bg-gray-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        {picking ? "Picking…" : pickLabel}
      </button>
    </div>
  );
}

export const CandidateCard = memo(CandidateCardImpl);
CandidateCard.displayName = "CandidateCard";
