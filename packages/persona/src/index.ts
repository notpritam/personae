// packages/persona/src/index.ts
// Public exports for @personae/persona.

export * from "./repo.js";
export * from "./validate.js";
export * from "./templates.js";
export * from "./workspace.js";
export { atomicWrite } from "./atomic-write.js";
export * from "./events.js";
export * from "./character-memory.js";
export * from "./assets.js";
export * from "./state.js";
export * from "./platform-thread.js";
export {
  writeInboxSnapshot,
  readInboxSnapshot,
  listAllInboxSnapshots,
  type InboxSnapshot,
  type InboxThreadEntry,
} from "./inbox-snapshot.js";
export {
  writeInboxList,
  readInboxList,
  listAllInboxLists,
  appendThreadMessages,
  readThreadMessages,
  type InboxList,
  type ScrapedInboxThreadEntry,
  type ScrapedThreadMessage,
  type ScrapedThreadMeta,
  type ScrapedThreadDoc,
} from "./inbox-scrape.js";
export {
  writeHomeSnapshot,
  readHomeSnapshot,
  listAllHomeSnapshots,
  type HomeSnapshot,
  type HomeSnapshotBody,
  type HomeProfile,
  type HomeInsights,
  type HomeTodos,
  type HomeTodoComment,
  type HomeRecentPost,
} from "./home-snapshot.js";
export { renderPersonaMd } from "./render-persona.js";
export {
  setIdentityDb,
  getIdentityDb,
  resolveIdentity,
  createPerson,
  addIdentity,
  identitiesOf,
} from "./identity.js";
export { readProfile, writeProfile, upsertProfile, type FanProfile } from "./profile.js";
export { readNotes, writeNotes } from "./notes.js";
export {
  createPersonRecord,
  readPersonRecord,
  addFact,
  updateFactStatus,
  readTwoSection,
  editOperatorBlock,
  appendAutoBlock,
  type TwoSectionFile,
  type PersonRecord,
} from "./people.js";
export { parseFacts, renderFacts, FACT_BANLIST } from "./facts.js";
