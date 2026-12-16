# Decision Ledger — Autonomous Execution

> Append-only. One line per non-trivial decision (review doc §7). The human reviews asynchronously — silence is never a gate.
> Format: `ID | Finding | Decision | Rationale | Rejected alternatives | Date`

| ID | Finding | Decision | Rationale | Rejected alternatives | Date |
| --- | --- | --- | --- | --- | --- |
| D-001 | A1 | Added `zod@4` and `vitest@5`; bumped `@types/node` `^20` → `^22.12` | vitest's optional peer requires `@types/node@^22 \|\| >=24`; matches the Node 22 runtime | `--legacy-peer-deps` (hides real mismatch); older vitest (stale) | 2026-12-15 |
| D-002 | F-03 / A4 | Persisted layout version bumped to **6**; `writeManorStateToDb` floors stored version at 6; `PUT` never defaults `version` below 5 | Additive columns (`revision`, `hitl_json`, `is_intake`, `thread_id`) via idempotent `ALTER TABLE`; prevents the destructive `< 5` upgrade from a missing version | Recreating tables (destructive); leaving version at 5 (loses layout provenance) | 2026-12-15 |
| D-003 | F-02 | On `409`, the client refreshes the base revision and retries **exactly once**, keeping local edits | Single-user-first product: last-write-wins preserves local work; server-wins would silently drop edits | Server-wins (data loss); infinite retry (loops); conflict banner only (poor UX) | 2026-12-15 |
| D-004 | A3 | Custom `.glb` bytes persist in **IndexedDB** (key `manor.custom-glb`) | Binary is only rendered client-side; zero schema change; reversible | Server blob storage (schema + upload route + auth surface) | 2026-12-15 |
| D-005 | F-04 | `POST reset` bypasses revision CAS (no base revision sent) | Reset is an explicit destructive user action — must always succeed | CAS on reset (would 409 the user's own confirmation) | 2026-12-15 |
| D-006 | F-04 | zod schemas validate **structure + bounds** only; deep semantics stay in the route sanitizer | Strangler migration: avoids duplicating 800 lines of nested types; byte cap guards the rest | Deep `ManorRoom` schema (double maintenance until F-09 migrates schema ownership) | 2026-12-15 |
| D-007 | F-04 | `/api/agent` validates payloads **before** checking `GEMINI_API_KEY` | Invalid input is a client error (400) regardless of server config; acceptance criterion "invalid payloads return 400" | Key check first (500 for bad client input) | 2026-12-15 |
| D-008 | AGENTS §3.1 | Fixed `ensureManorDb` init-promise poisoning + `file::memory:` preservation inside Phase 1 | Both are standing MUST invariants; the retry path in F-02 is meaningless if a transient failure permanently poisons the client | Leaving for F-09 (would leave F-02's Retry button non-functional after one DB error) | 2026-12-15 |
| D-009 | F-02 | Hydration kicks off via `queueMicrotask` instead of a direct effect call | Satisfies `react-hooks/set-state-in-effect` (React Compiler lint) without changing behavior; StrictMode double-mount guarded by cancellation flag | Inline IIFE (breaks Retry reuse); lint suppression (hides the rule) | 2026-12-15 |
| D-010 | F-10 | Upload success message shown only after extension/size/magic-byte validation **and** IndexedDB persistence; viewport parse failures surface via `onCustomGlbError` → error banner | Never claim "Loaded" before the bytes are validated and stored; parse errors must not be silent | Pre-validating in the drawer only (viewport parse can still fail silently) | 2026-12-15 |

| D-011 | A1 | Committed `package-lock.json` alongside `bun.lock` | zod/vitest must be reproducible for the Phase 4 CI job; bun is unavailable in this sandbox so `bun.lock` cannot be regenerated — CI (F-16) will pin one lockfile | Editing `bun.lock` by hand (impossible without bun); no lockfile (unreproducible CI) | 2026-12-15 |
| D-012 | F-16 (partial) | `tsconfig.tsbuildinfo` churn left **uncommitted** (still tracked) | Tracked build artifact must not absorb feature commits; untracking lands with F-16's `.gitignore` fix | Committing the churn (pollutes history); untracking now (bundles F-16 into Phase 1) | 2026-12-15 |

## Layer Debt (strangler leftovers)

- `lib/db/index.ts` still owns raw DDL + ad-hoc `ALTER` migrations — replaced by versioned `drizzle-kit` migrations in **F-09**.
- `app/api/agent/route.ts` still builds prompts inline — moves to `lib/prompts/*.v<N>.ts` in **F-06**, and the monolithic call becomes a compiled `StateGraph` in **F-01**.
- `components/*` still import `lib/three/*` and `lib/adapters/*` directly — viewport driver boundary hardens in **F-07/F-08**.
- Whole-state `PUT /api/manor` retained (client queue + CAS now safe) — granular CRUD routes land in **F-09**.
- `chat_messages` still truncates to the last 80 rows on write — pagination in **F-09**.
- No ESLint `no-restricted-imports` layer rules yet — added with the CI/fitness-function work in **F-16** (needs the final layer map after F-01/F-09 land).
