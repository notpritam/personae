// packages/persona/src/render-persona.ts
// Re-renders persona.md's AUTO block from events + memory entries flagged include_in_persona_md.
// OPERATOR block is sacred — never touched.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { Event, MemoryCategory, MemoryEntry } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { listEvents } from "./events.js";
import { listMemory } from "./character-memory.js";
import { personaPath } from "./workspace.js";

const BEGIN_AUTO = "<!-- BEGIN AUTO -->";
const END_AUTO = "<!-- END AUTO -->";
const BEGIN_OPERATOR = "<!-- BEGIN OPERATOR -->";
const END_OPERATOR = "<!-- END OPERATOR -->";

const CATEGORY_ORDER: readonly MemoryCategory[] = [
  "personality",
  "preferences",
  "relationships",
  "backstory_beats",
  "skills",
  "fears",
  "goals",
  "other",
];
const CATEGORY_DISPLAY: Record<MemoryCategory, string> = {
  personality: "Personality",
  preferences: "Preferences",
  relationships: "Relationships",
  backstory_beats: "Backstory beats",
  skills: "Skills",
  fears: "Fears",
  goals: "Goals",
  other: "Other",
};

function buildAutoBlock(events: Event[], memory: MemoryEntry[]): string {
  const flaggedEvents = events.filter((e) => e.include_in_persona_md);
  const flaggedMemory = memory.filter((m) => m.include_in_persona_md);

  if (flaggedEvents.length === 0 && flaggedMemory.length === 0) {
    return [
      BEGIN_AUTO,
      "",
      "_no flagged entries — toggle 'include in persona.md' on events or memory to populate this block_",
      "",
      END_AUTO,
    ].join("\n");
  }

  const lines: string[] = [BEGIN_AUTO, ""];

  if (flaggedEvents.length > 0) {
    lines.push("## Timeline", "");
    for (const e of flaggedEvents) {
      const loc = e.location !== undefined ? ` (${e.location})` : "";
      const desc = e.description.length > 0 ? ` — ${e.description}` : "";
      lines.push(`- **${e.date}**${loc}: ${e.title}${desc}`);
    }
    lines.push("");
  }

  if (flaggedMemory.length > 0) {
    lines.push("## Self-knowledge", "");
    for (const cat of CATEGORY_ORDER) {
      const inCat = flaggedMemory.filter((m) => m.category === cat);
      if (inCat.length === 0) continue;
      lines.push(`**${CATEGORY_DISPLAY[cat]}**`, "");
      for (const m of inCat) {
        lines.push(`- ${m.key}: ${m.value}`);
      }
      lines.push("");
    }
  }

  lines.push(END_AUTO);
  return lines.join("\n");
}

interface ParsedPersona {
  beforeAuto: string; // any prelude content before the AUTO block; "" if none
  hasMarkers: boolean;
  operatorBlock: string; // including BEGIN/END OPERATOR markers; "" if absent
  legacyBody: string; // raw existing content (used when migrating from no-markers)
}

function parsePersonaMd(content: string): ParsedPersona {
  const autoStart = content.indexOf(BEGIN_AUTO);
  const operatorStart = content.indexOf(BEGIN_OPERATOR);
  if (autoStart === -1 || operatorStart === -1) {
    return { beforeAuto: "", hasMarkers: false, operatorBlock: "", legacyBody: content };
  }
  const operatorEnd = content.indexOf(END_OPERATOR, operatorStart);
  if (operatorEnd === -1) {
    return { beforeAuto: "", hasMarkers: false, operatorBlock: "", legacyBody: content };
  }
  return {
    beforeAuto: content.slice(0, autoStart),
    hasMarkers: true,
    operatorBlock: content.slice(operatorStart, operatorEnd + END_OPERATOR.length),
    legacyBody: "",
  };
}

export async function renderPersonaMd(name: string): Promise<void> {
  const path = personaPath(name);
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const [events, memory] = await Promise.all([listEvents(name), listMemory(name)]);
  const autoBlock = buildAutoBlock(events, memory);
  const parsed = parsePersonaMd(existing);

  let next: string;
  if (parsed.hasMarkers) {
    next = parsed.beforeAuto + autoBlock + "\n\n" + parsed.operatorBlock + "\n";
  } else {
    // First render: wrap legacy content as OPERATOR block.
    const legacy = parsed.legacyBody.replace(/\n+$/, "");
    next = autoBlock + "\n\n" + BEGIN_OPERATOR + "\n" + legacy + "\n" + END_OPERATOR + "\n";
  }
  await atomicWrite(path, next);
}
