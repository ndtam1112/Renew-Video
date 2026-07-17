# Project instructions

## Mission

Complete this repository as a reliable AI video recreation studio.

The current architecture uses Gemini API for video analysis.
Do not attempt to restore local-only AI unless the task explicitly requests it.

## Priority

Always prioritize work in this order:

1. Deterministic runtime and environment validation
2. Authoritative scene-to-render timeline contract
3. End-to-end render completion
4. Operator review UI
5. Automated tests and release hardening
6. Analysis quality improvements

## Working rules

- Inspect the existing repository before changing code.
- Reuse existing packages, patterns, schemas, and utilities.
- Do not duplicate existing functionality.
- Do not introduce a new framework or major dependency unless necessary.
- Keep changes scoped to the requested objective.
- Use strict TypeScript types.
- Validate external and AI-generated data at runtime.
- Make pipeline stages idempotent where possible.
- Never silently swallow errors or use a fallback without recording it.
- Preserve backward compatibility unless explicitly documented otherwise.
- Update documentation when commands, environment variables, ports, or behavior change.

## Required verification

Before declaring completion:

1. Run workspace typecheck.
2. Run workspace build.
3. Run relevant unit or integration tests.
4. Exercise the affected API or pipeline path.
5. Inspect the final diff for unrelated changes.

Fix failures caused by your changes.

## Completion report

Report:

- objective completed
- files changed
- important architectural decisions
- commands executed and results
- remaining risks or blockers

Do not claim completion when verification has not passed.