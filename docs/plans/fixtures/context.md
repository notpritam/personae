<!-- docs/plans/fixtures/context.md -->
<!-- Real DOM captures referenced by plan documents — used as starting fixtures for tests when implementation begins. -->

# fixtures

DOM captures from external surfaces (e.g. Meta Business Suite) that plans reference. Each file is a snapshot, dated, with a header noting the source URL and capture date. Used as test fixtures during implementation; copy/move into the relevant package's `tests/__fixtures__/` when the test suite is wired up.

## Contents

- `bs-conversation-1.html` — Meta Business Suite inbox capture (2026-05-13), open IG DM thread with @\_sasaki.rin showing inbound + outbound messages. Anchored by Phase 6 plan Appendix A.
