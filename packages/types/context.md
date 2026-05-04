<!-- packages/types/context.md -->
<!-- Feature folder context for shared TypeScript types across the workspace. -->

# @personae/types

> Cross-subsystem TypeScript types used by every package in the workspace.

## Purpose

Single source of truth for IDs, persona schemas, voice rules, flux config, and other types referenced by multiple packages. Avoids duplication and ensures every consumer agrees on shapes.

## Public API

Everything is exported from `src/index.ts`. Submodules (`ids.ts`, `persona.ts`, etc.) are internal-only — consumers import via the package root.

## Internal flows

None. This is a pure type-only package with no runtime behavior.

## Dependencies

- **Imports:** none (type-only)
- **Used by:** every other package

## Relations

This package has no state. It defines vocabulary.

## Tests

None — types are type-only and verified by `tsc`.
