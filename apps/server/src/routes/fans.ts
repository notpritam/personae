// apps/server/src/routes/fans.ts
// Read-only endpoints over per-fan records. The dashboard surfaces this
// instead of the raw scrape inbox snapshot — survives scrape cache wipes,
// joins multi-platform identities under a single person_id, and exposes
// the AI-readable profile + (future) facts/likes/etc.
//
//   GET /                       -> FanListEntry[] (sorted by last_seen_ts desc)
//   GET /:person_id             -> FanListEntry | 404
//   GET /:person_id/notes       -> { body: string }
//   PUT /:person_id/notes       -> { ok: true }
//   GET /:person_id/facts       -> { body: string }
//   GET /:person_id/likes       -> { body: string }
//   GET /:person_id/dislikes    -> { body: string }
//   GET /:person_id/boundaries  -> { body: string }
//   GET /:person_id/timeline    -> { body: string }
//   POST /:person_id/extract-facts -> { appended: number }
//   POST /:person_id/refresh-context -> { length: number }
//   GET  /:person_id/context -> { body: string }

import { Hono } from "hono";
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  avatarDir,
  defaultFanControls,
  getIdentityDb,
  identitiesOf,
  personBoundariesPath,
  personDislikesPath,
  personFactsPath,
  personLikesPath,
  personTimelinePath,
  readFanControls,
  readFanLearned,
  readNotes,
  readProfile,
  writeFanControls,
  writeFanLearned,
  writeNotes,
  type FanControls,
  type FanProfile,
} from "@personae/persona";
import { asPersonId } from "@personae/types";
import { extractFacts, readContext, refreshContext } from "../fan-summarizer.js";

export const fans = new Hono<{ Variables: { avatarName: string } }>();

interface FanIdentityView {
  platform: string;
  handle: string;
}

interface FanListEntry {
  person_id: string;
  profile: FanProfile;
  identities: FanIdentityView[];
}

async function buildEntry(avatarName: string, personIdRaw: string): Promise<FanListEntry | null> {
  const personId = asPersonId(personIdRaw);
  const profile = await readProfile(avatarName, personId);
  if (!profile) return null;
  const ids = await identitiesOf(avatarName, personId);
  return {
    person_id: personIdRaw,
    profile,
    identities: ids.map((i) => ({ platform: i.platform, handle: i.handle })),
  };
}

fans.get("/", async (c) => {
  const name = c.get("avatarName");
  // ?include=all surfaces comment-only commenters too. Default behaviour
  // hides them — fans are people we've actually DMed back-and-forth.
  // Commenters still have person records (so we can ATTRIBUTE comments
  // and use them as reply grounding), but they don't clutter the inbox
  // until they DM us.
  const includeAll = c.req.query("include") === "all";
  const peopleRoot = join(avatarDir(name), "people");
  if (!existsSync(peopleRoot)) return c.json([]);
  const dirents = await readdir(peopleRoot, { withFileTypes: true });
  const out: FanListEntry[] = [];
  for (const d of dirents) {
    if (!d.isDirectory()) continue;
    if (!d.name.startsWith("prs_")) continue;
    const entry = await buildEntry(name, d.name);
    if (entry === null) continue;
    if (!includeAll && entry.profile.msg_count === 0) continue;
    out.push(entry);
  }
  out.sort((a, b) => (b.profile.last_seen_ts ?? "").localeCompare(a.profile.last_seen_ts ?? ""));
  return c.json(out);
});

fans.get("/:person_id", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const entry = await buildEntry(name, personIdRaw);
  if (!entry) return c.json({ error: "not_found" }, 404);
  return c.json(entry);
});

// Comments this person has left across every scraped post. Used by the
// fan-detail UI for context and by the reply prompt builder to ground a
// response on what they've already said publicly.
fans.get("/:person_id/comments", async (c) => {
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const db = getIdentityDb();
  if (!db) return c.json([]);
  const rows = db
    .prepare(
      `SELECT c.comment_id, c.post_id, c.commenter_handle, c.utime, c.text_preview,
              c.likes_count, c.status, c.first_seen_at, c.last_seen_at,
              p.caption AS post_caption, p.media_type AS post_media_type
       FROM comment_index c
       LEFT JOIN post_index p ON p.post_id = c.post_id
       WHERE c.person_id = ?
       ORDER BY c.utime DESC
       LIMIT 100`,
    )
    .all(personIdRaw);
  return c.json(rows);
});

fans.get("/:person_id/notes", async (c) => {
  const name = c.get("avatarName");
  const personId = asPersonId(decodeURIComponent(c.req.param("person_id")));
  const body = await readNotes(name, personId);
  return c.json({ body });
});

fans.put("/:person_id/notes", async (c) => {
  const name = c.get("avatarName");
  const personId = asPersonId(decodeURIComponent(c.req.param("person_id")));
  const payload = (await c.req.json()) as { body?: unknown };
  if (typeof payload.body !== "string") {
    return c.json({ error: "body must be a string" }, 400);
  }
  await writeNotes(name, personId, payload.body);
  return c.json({ ok: true });
});

async function readIfExists(path: string): Promise<string> {
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

fans.get("/:person_id/facts", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readIfExists(personFactsPath(name, personIdRaw));
  return c.json({ body });
});

fans.get("/:person_id/likes", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readIfExists(personLikesPath(name, personIdRaw));
  return c.json({ body });
});

fans.get("/:person_id/dislikes", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readIfExists(personDislikesPath(name, personIdRaw));
  return c.json({ body });
});

fans.get("/:person_id/boundaries", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readIfExists(personBoundariesPath(name, personIdRaw));
  return c.json({ body });
});

fans.get("/:person_id/timeline", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readIfExists(personTimelinePath(name, personIdRaw));
  return c.json({ body });
});

fans.post("/:person_id/extract-facts", async (c) => {
  const name = c.get("avatarName");
  const personId = asPersonId(decodeURIComponent(c.req.param("person_id")));
  try {
    const result = await extractFacts(name, personId);
    return c.json(result);
  } catch (e) {
    return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});

fans.post("/:person_id/refresh-context", async (c) => {
  const name = c.get("avatarName");
  const personId = asPersonId(decodeURIComponent(c.req.param("person_id")));
  try {
    const result = await refreshContext(name, personId);
    return c.json(result);
  } catch (e) {
    return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});

fans.get("/:person_id/context", async (c) => {
  const name = c.get("avatarName");
  const personId = asPersonId(decodeURIComponent(c.req.param("person_id")));
  const body = await readContext(name, personId);
  return c.json({ body });
});

fans.get("/:person_id/learned", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const body = await readFanLearned(name, personIdRaw);
  return c.json({ body });
});

fans.put("/:person_id/learned", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const payload = (await c.req.json()) as { body?: unknown };
  if (typeof payload.body !== "string") return c.json({ error: "body must be a string" }, 400);
  await writeFanLearned(name, personIdRaw, payload.body);
  return c.json({ ok: true });
});

fans.get("/:person_id/controls", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const controls = await readFanControls(name, personIdRaw);
  return c.json(controls);
});

fans.put("/:person_id/controls", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const patch = (await c.req.json()) as Partial<FanControls>;
  const next = await writeFanControls(name, personIdRaw, patch);
  return c.json(next);
});

fans.post("/:person_id/controls/reset", async (c) => {
  const name = c.get("avatarName");
  const personIdRaw = decodeURIComponent(c.req.param("person_id"));
  const next = await writeFanControls(name, personIdRaw, defaultFanControls());
  return c.json(next);
});
