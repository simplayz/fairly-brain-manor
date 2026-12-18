# CR-001: Child-safe, truthful learning foundation

- **Status:** Proposed; **Phase 1 (R-01/R-02) is implemented with local verification evidence, pending review/acceptance**; **R-03 has an approved plan and is implemented with local verification evidence, also pending owner acceptance**; R-04–R-09 remain gated as noted.
- **Date (UTC):** 2026-12-18
- **Reviewed baseline:** `1f1bb5555980420f8577f3547449fc1a247853da` (historical review reference; object unavailable in this checkout)
- **Implementation base:** `3af750e4ae7628e3e2dafd5bf54976ef2ec3b1f5`
- **Branch:** `arena/a942ca9b-fairly-brain-manor`
- **Type:** Security / correctness / accessibility / learning-design / performance / CI
- **Architecture:** [ADR-0001](../adr/0001-child-safe-truthful-learning.md)
- **Evidence:** [Five-lens review](../review/20261218-five-lens-review.md)
- **Execution handoff:** [R-01/R-02 prompt](./CR-001-execution-prompt.md)
- **Hosted verification:** [Proposed migration/live-provider/retention/safety plan](./CR-001-hosted-verification-plan.md) — **NOT RUN; owner inputs and separate action approval required**

> This document records the proposed architecture, Phase 1 evidence, and the separately approved R-03 plan/implementation evidence. It does **not** record ADR-0001 acceptance, Phase 1 or R-03 owner acceptance, or approval of R-04–R-09. Live-model tutoring/safety, hosted migration, provider retention, physical-GPU performance, and comprehensive accessibility remain unverified.

## 1. Requested outcome

Make Storybook Manor safer and more truthful before adding engagement or visual complexity. A child should be able to choose one activity, try a task, receive an appropriate hint, understand the next step, reflect, and continue or stop—with readable controls, honest save/run state, minimal data sharing, and no requirement to operate a 3D camera.

Phase 1 has two concrete outcomes:

1. malformed nested API requests fail with **400 before prohibited side effects**;
2. the **production compiled workflow** uses the intended hint-first prompt composition, proven by inspecting actual model input.

## 2. Scope and phase gates

| Phase | IDs | Status | Reason / dependency |
| --- | --- | --- | --- |
| **1 — Contract foundation** | **R-01, R-02** | **Implemented; local gates passed; review pending** | Deep validation and production prompt wiring are implemented with mocked provider/DB evidence. No migration or auth redesign was needed. Owner acceptance and environment-specific NOT RUN items remain explicit below. |
| **2 — Child trust and data scope** | **R-03** | **Implemented; local gates passed; owner review pending** | Only `token-cookie`, `default-content`, `persisted-ttl`, `document-current`, and `checkpoints-7d` were approved. Local evidence is recorded below; hosted/live safety and retention gates remain open. |
| **3 — Truthful experience** | **R-04, R-05, R-06, R-07** | Proposed after Phase 1 | UI/state work is separable, but chat retention, milestone definitions, and cancellation semantics need explicit acceptance decisions. |
| **4 — Art and rendering** | **R-08** | **Blocked pending art/font approval and real-GPU baseline** | Core art direction and font assets should not change silently; current FPS evidence is software-only. |
| **5 — Continuous verification** | **R-09** | **Blocked pending owner quota decision** | CI is manually disabled for Actions quota; restoring triggers/enablement is an owner action. |

Phase numbering describes a safe delivery order, not a change to the R-ID priorities in the review.

## 3. Phase 1 — requirements and local implementation status

### R-01 — Shared deep request validation (P0)

**Problem evidence:** `lib/application/dto/schemas.ts` validates only shallow nested records; `app/api/manor/route.ts` and `app/api/agent/route.ts` cast parsed values to richer internal types. Review probes produced HTTP 200 SSE errors for `workflow.nodes=[null]` and node starts before an SSE error for `rooms[0].notes=null`. A missing room `notes` manor PUT produced 500 rather than 400.

**Required change:**

- Create or refactor shared runtime schemas so manor PUT, agent POST, and workflow import use consistent deep node/edge/room/fairy/chat contracts for every field consumed downstream.
- Validate required nested collections and fields, enum values, finite numbers, string/collection bounds, optional/nullable distinctions, and references already treated as semantic contract by the application.
- Remove reliance on `as unknown as` casts to make invalid data appear valid. Add compile-time contract checks between schema inference and domain types where practical.
- Make unknown-key behavior explicit. Do not allow default Zod stripping or a sanitizer to silently omit persisted fields. If strict unknown-key rejection would break valid current/legacy snapshots, use a documented preservation policy or stop for a versioned contract decision.
- Perform all deep validation before manor `saveManor`/DB writes and before agent model/reader/checkpointer construction, graph compilation, node/tool execution, or SSE/graph stream creation.
- Return a generic, safe **400 JSON** error with bounded field-path issues for schema-invalid input; preserve **413** for transport byte-cap violations. Never return raw exceptions or stack traces.

**Acceptance criteria:**

1. **R01-AC1 — adversarial matrix:** null, missing, wrong-type, wrong-enum, non-finite-number, schema-bound-violating, duplicate-ID, and dangling-reference cases are covered for every nested contract consumed by the routes; existing transport byte-cap cases retain their separate 413 contract.
2. **R01-AC2 — agent side-effect proof:** for each schema-invalid nested agent request within transport byte limits, the response is 400 JSON and spies prove zero DB writes, graph compilation/execution, node starts, tool calls, SSE/graph streams, model construction, and model calls. Missing provider configuration must not change the 400 result.
3. **R01-AC3 — manor side-effect proof:** malformed manor PUTs return 400 before repository/DB writes; a follow-up read proves the prior revision and every prior field remain unchanged.
4. **R01-AC4 — valid compatibility:** `DEFAULT_MANOR_STATE`, the current browser agent payload, default workflow, optional fields, HITL/suggestion/receipts, and representative legacy valid fixtures parse and round-trip without silent omission or truncation.
5. **R01-AC5 — no regression:** existing auth/origin/size/rate-limit behavior, revision conflicts, failed-GET autosave protection, secret handling, HITL resume, exporters, and sanitized 500 responses still pass their tests.
6. **R01-AC6 — explicit unknowns:** tests document whether each unknown-field case is rejected or preserved; no case is silently stripped.

### R-02 — Production `synthesizer.v3` integration (P0)

**Problem evidence:** `lib/application/workflow/compile.ts` imports `supervisor.v3` but `synthesizer.v2`; `synthesizer.v2` composes `child-mode.v1`. `tests/child-mode-v2.test.ts` imports v3 directly and therefore does not prove production wiring.

**Required change:**

- Wire the production compiler to `synthesizer.v3`, preserving the stable v2 user prompt, suggestion extraction contract, untrusted-data boundaries, and response budgets composed by v3.
- Do not edit historical prompt files in place or silently change prompt text/model settings. Any necessary prompt revision requires a new version and changelog under `AGENTS.md`.
- Add an integration test through `compileManorWorkflow` and graph execution that captures the actual messages/options received by the mocked model at the synthesizer call.

**Acceptance criteria:**

1. **R02-AC1 — production input:** the compiled child run's actual synthesizer system input contains the `child-mode.v2` hint-first rule and transparent-AI identity rule.
2. **R02-AC2 — exactly once:** the child instruction layer appears exactly once; the adult run remains byte-for-byte equivalent to the established non-child base instruction and contains no child layer.
3. **R02-AC3 — contracts preserved:** structured suggestion extraction, room-findings delimiters, output bounds, timeout signal, HITL interrupt/resume, and safe-fallback behavior pass existing and new tests.
4. **R02-AC4 — regression sensitivity:** the integration test fails if the compiler is pointed back to the v2 child composition; a direct import/metadata assertion alone is not accepted.
5. **R02-AC5 — honest model status:** mocked integration may prove wiring, but live provider tutoring and exact production model/temperature evaluation remain **NOT RUN** until performed with an approved credential and test plan.

### Phase 1 expected files

Expected, subject to re-verification and a minimal-design plan:

- `lib/application/dto/schemas.ts` and/or focused new modules under `lib/application/dto/`
- `app/api/agent/route.ts`
- `app/api/manor/route.ts`
- `lib/application/workflow/compile.ts`
- focused route/schema tests and a production compiler prompt-integration test under `tests/`
- `lib/types.ts` only if a real contract mismatch is discovered; persisted-field changes trigger the full synchronization playbook and may require stopping for approval

### Phase 1 required verification

```bash
npm run typecheck
npm run lint
npm test -- --reporter=dot
npm run build
npm run test:e2e
```

Also run the new targeted tests independently and report exact counts. Use temporary SQLite files and mocked model/tool/DB spies. Do not use or record real credentials. If E2E or another check cannot run, report **NOT RUN (<exact reason>)**.

## 4. Approved R-03 implementation and later proposed requirements

### R-03 — Scoped Pip chat and honest parental policy (P0, plan approved)

**Required outcome:** child requests use the minimum necessary server-authorized room/tool/profile scope; clients cannot escalate by changing `kidMode`, room arrays, workflow, or consent flags. Privacy copy states what is sent, where it may persist, and what the parental gate does not protect.

**Acceptance criteria:**

- Server-derived child/adult context and explicit room/tool/profile allowlists are tested against tampered requests.
- Ordinary child activities do not send unrelated rooms, profile facts, adult workflow controls, or history by default; any exception is visible and separately consented.
- Direct API calls receive the same restrictions as the UI; HITL resume cannot grant new permissions.
- The parental policy names its actual assurance level. Arithmetic friction is not described as authentication or a complete safety boundary.
- Provider retention, chat/checkpoint persistence, IndexedDB, backups/WAL, and deletion limits are documented for the deployment.
- Live safety/privacy evaluation is performed before calling the capability child-safe.

**Plan gate:** product/security approved **only R-03** with five scope decisions: `token-cookie`, `default-content`, `persisted-ttl`, `document-current`, and `checkpoints-7d`. This did not accept ADR-0001 or authorize R-04–R-09.

**Implemented plan contract:**

- **`token-cookie`:** the existing server-only manor token verifies parent login/bearer auth and derives a domain-separated HMAC session key. Adult cookies expire after eight hours; child capability cookies after seven days. Cookies are `HttpOnly; Secure; SameSite=Strict; Path=/`; claims are strictly parsed and compared timing-safely. There is no anonymous local bypass, arithmetic authentication, per-user account, or age verification.
- **`default-content`:** fresh child input is limited to goal, optional allowlisted room, and bounded image shape. Four shipped default rooms are available (`library`, `parlor`, `turret`, `atelier`; default `atelier`). The server clones one default room and fixes start → router → one room subagent → synthesizer → end, with only `route_classifier`, `search_room_notes`, `read_resources`, and `list_tasks`. Saved/custom rooms, Observatory, profile facts, adult workflow/history, and mutation suggestions are excluded.
- **`persisted-ttl`:** additive `child_threads` metadata stores thread/session IDs, room, scope version/fingerprint, creation, and fixed expiry only. Resume requires the same session and scope; clients cannot choose a fresh thread or expand permissions.
- **`document-current`:** README, environment template, operating guide, CR, and ADR describe the actual assurance and retention limits rather than claiming comprehensive child safety.
- **`checkpoints-7d`:** child checkpoint cleanup is keyed to the fixed session/thread expiry and runs on child requests rather than as a background job. Explicit deletion covers live metadata/checkpoints only; failure is reported and metadata is retained for retry where possible. WAL, backups, replicas, browser storage, and provider copies are not claimed to be erased.

Supervisor resume now reads the pending interrupt from `graph.getState()` and recompiles with that server-derived value. The compiler re-enters the persisted `interrupt()` **before** calling the router model on resume; fresh runs retain decide-then-interrupt behavior. Missing, malformed, completed, and kind-mismatched resume state fails closed. Picture sharing requires both child and adult identity and remains `MULTIMODAL_MODEL`-gated.

**Acceptance status:** local mocked/temporary-SQLite/real-graph and Chromium evidence is recorded in §9. Live safety/privacy evaluation is **NOT RUN**, so R-03 is not marked Accepted/Complete and the capability is not called comprehensively child-safe.

### R-04 — Truthful loading/offline/save states and chat-cap handling (P1)

**Acceptance criteria:**

- Initial loading, hydrated/ready, offline, saving, saved, conflict, and failed states have distinct text and non-color cues.
- Offline/disabled Send never displays “Ready to learn”; activity counts represent a defined attempt/milestone rather than an unsent click.
- Failed initial GET still never arms autosave; failed/conflicted saves remain visibly unsaved and reload warnings are accurate.
- At the 500-message server boundary, the client prevents or explains the failure before loss; existing history is never silently truncated. A non-destructive retention/export/archive policy is explicitly chosen and tested.
- Browser tests reproduce offline send, stuck save, conflict, reload, and cap behavior at 360×800.

**Gate:** product must choose the chat retention/cap policy and milestone/count semantics where they affect stored user data.

### R-05 — Milestone-only celebration and real cancellation (P1)

**Acceptance criteria:**

- SSE `done`, safe fallback, error, cancellation, and mere activity selection do not inherently trigger praise.
- A documented genuine milestone triggers at most one gentle, dismissible, reduced-motion-aware celebration; no streak, shame, pressure, hidden score, or loss aversion is added.
- Stop is keyboard/touch operable at 360×800 and aborts client stream consumption; server/model cancellation is propagated where supported.
- The UI distinguishes cancelled, failed, paused, safe-fallback, and completed states. Work already persisted or executed is not falsely described as rolled back.
- Rapid submit, Stop, retry, HITL resume, and component unmount tests leave no stale timers, locks, speech, or state updates.

**Gate:** agree on milestone taxonomy and cancellation guarantees before implementation.

### R-06 — Dialog focus, contrast, and child usability (P1)

**Acceptance criteria:**

- Parent, privacy, tour, and confirmation dialogs move focus inside on open, contain Tab/Shift+Tab, support Escape where appropriate, and restore focus to the invoking control on close.
- Background content is inert while modal; accessible names/descriptions and error announcements are verified with assistive technology.
- Body text and button labels meet **WCAG AA ≥4.5:1** in all five themes, including Twilight and HITL/accent pairs; focus indicators remain visible.
- Child body copy is **≥18 px**, primary targets **≥60×60 px**, labels are not truncated, and essential meaning does not depend on emoji or color.
- Keyboard and touch complete choose → ask/try → hint → reflect → exit/continue at **360×800**, with reduced motion, muted audio, and no WebGL.

### R-07 — Truthful keyboard/mobile graphs and non-blocking SSE (P1)

**Acceptance criteria:**

- Every graph has an ordered text equivalent listing node/edge labels and explicit persisted/draft/suggested/live/estimate plus running/succeeded/failed/paused states where known.
- Keyboard users can inspect every node/edge without drag, pinch, or camera skill; sampled non-focusable `DIV` nodes are replaced or supplemented by an equivalent accessible representation.
- At 360×800, graph order remains understandable, content fits or has an obvious accessible scrolling/list alternative, and controls meet target/contrast requirements.
- Runtime status comes from actual events; topology alone never implies execution or persistence success.
- Removing the per-`node_start` 900 ms await from the SSE consumption path means a delayed camera animation cannot delay subsequent events/final results. Reduced-motion mode skips nonessential camera movement.

### R-08 — Decluttering, self-hosted fonts, and steady render evidence (P2, gated)

**Acceptance criteria:**

- Task-critical child flows contain one clear primary action and no duplicate headers/welcome copy; visual decluttering improves task completion rather than adding spectacle.
- Appropriately licensed fonts are self-hosted or otherwise served without a required third-party runtime request; offline/system fallback remains readable and licenses are recorded.
- An explicit renderer readiness/steady signal distinguishes environment/precompute/initialization/shadow work from consecutive steady manor frames; fixed 350 ms sleeps and raw frame count are not used as proof.
- Desktop, mobile, and software profiles assert multiple consecutive steady frames within `AGENTS.md` budgets. The review baseline to preserve or improve is 225,614 triangles/174 calls for the sampled forced-desktop steady scene and 37,430/58 for software WebGL.
- Undefined material-parameter warnings are reproduced and fixed without changing intended materials; disposal/LOD/incremental-update/context-loss tests pass.
- Physical-GPU FPS and final art review are performed on identified hardware before making performance/art claims.

**Gate:** explicit approval for core art direction, font assets/licenses, and the target hardware/test method.

### R-09 — Reliable, quota-aware CI (P2, gated)

**Acceptance criteria:**

- Owner-approved push/pull-request triggers and required checks are restored; manual-only/disabled status is not represented as continuous verification.
- Wall-clock assertions such as `durationMs < 80` use injected/controlled clocks or contract-appropriate bounds, eliminating the observed hosted-runner flake without hiding real regressions.
- Render E2E uses explicit steady signals and consecutive-frame assertions rather than fixed sleeps.
- Unit, typecheck, lint, build, and E2E responsibilities are explicit; quota-limited/manual jobs are labeled with owner-approved cadence and local equivalents.
- A clean CI run and a deliberately failing contract test prove that the gate can both pass and fail.

**Gate:** repository owner must approve Actions/runner quota and re-enable the workflow.

## 5. Rollout, observability, and rollback

- Land **R-01 and its route/compatibility tests atomically** before starting R-02, so valid-traffic regressions and prompt-wiring changes can be evaluated independently.
- Phase 1 authorizes no persisted schema migration. If one becomes necessary, stop for approval; do not improvise a data rewrite or destructive rollback.
- Observe validation outcomes by route and bounded issue path/count only. Do not log request bodies, room contents, prompts, credentials, or provider responses. Monitor valid-payload rejections, unexpected 500 responses, and SSE execution errors.
- If a valid-traffic regression requires backout, revert only the affected phase through the normal reviewed Git process. Reverting R-01 reopens the malformed-input risk, so a reviewed roll-forward fix is preferred; never “roll back” by deleting or rewriting user data.
- Reverting R-02 restores the older child prompt composition and must be recorded as a tutoring regression, not treated as a neutral configuration toggle.
- Later phases do not start automatically after Phase 1; their explicit gates and evidence requirements remain in force.

## 6. Non-goals and standing constraints

- No shame, pressure, streaks, loss aversion, hidden scoring, or attention-optimization mechanics.
- No essential task gated behind 3D camera skill.
- No silent chat truncation, persisted-field omission, offline default-state overwrite, or weakening of revision/conflict protection.
- No exposed secrets, raw 500 errors, unbounded payloads, unversioned production prompt edits, or prose-only HITL/safety controls.
- No regression to exporters, prompt delimiters/schemas, HITL resume, suggestion receipts, planning isolation, 3D disposal/LODs, or render budgets.
- No claim of live-model safety/tutoring quality, physical-GPU FPS, comprehensive accessibility, or user feedback without direct evidence.
- No branch creation/switching, commit, push, merge, or PR unless separately and explicitly instructed.

## 7. Open decisions

| ID | Decision needed | Blocks |
| --- | --- | --- |
| **Q-01** | **Phase 1 tested policy is recorded in §8.** If real valid/legacy snapshots outside that inventory conflict with strict unknown-key or semantic validation, what versioned preservation/recovery policy is acceptable? Real-user snapshot inventory is **NOT RUN**. | Only an untested real-snapshot conflict; no known conflict in the current/default/representative legacy fixtures. |
| **Q-02** | **Resolved only for the approved R-03 plan recorded in §4.** Deployment-specific proxy/account requirements, provider retention, hosted migration, and live assurance remain unverified. | Does not block the approved local R-03 implementation; owner acceptance and environment-specific gates remain. |
| **Q-03** | What non-destructive chat retention/export/archive behavior should occur at 500 messages, and what event increments an activity count? | R-04 cap/count portions |
| **Q-04** | Which observable learning events qualify as milestones, and which cancellation/rollback guarantees can the provider/checkpointer actually provide? | R-05 |
| **Q-05** | What art direction, font licenses/assets, and physical-GPU devices are approved? | R-08 |
| **Q-06** | What CI cadence and Actions/runner quota will the owner fund? | R-09 |

## 8. Completion evidence and handoff

**Current Phase 1 implementation evidence:** **local implementation and executed checks PASS; owner review/acceptance is PENDING.** This does not mark ADR-0001 or any R-ID Accepted/Complete and does not authorize later phases.

- **Branch:** `arena/a942ca9b-fairly-brain-manor`
- **Implementation base:** `3af750e4ae7628e3e2dafd5bf54976ef2ec3b1f5`
- **Review handoff:** Phase 1 was committed and pushed separately for owner review; Phase 1 itself made no dependency change, persisted migration, or historical prompt edit. R-03's separately approved additive migration and the combined owner-review handoff are recorded in §9.
- **Historical comparison:** diff against reviewed baseline `1f1bb5555980420f8577f3547449fc1a247853da` is **NOT RUN (object unavailable in this checkout)**. Evidence below is against the available implementation base, fetched Phase 1 commit, and final product/test tree.

### Phase 1 executed verification (phase-final code)

| Command / check | Result |
| --- | --- |
| `npm ci --legacy-peer-deps --no-audit --no-fund` | **PASS** — 595 packages installed; no dependency manifest changed. |
| `npx vitest run tests/deep-request-validation.test.ts --reporter=dot` | **PASS — 563/563**. Includes 121 agent-schema adversarial cases plus one transport-dominated schema-only case, 212 manor-schema cases, the same 212 manor route/read-back cases, compatibility controls, bounded issues, and the exact-500-chat persistence check. The agent/manor matrices share 93 nested room/fairy/workflow cases. |
| `npx vitest run tests/agent-request-side-effects.test.ts --reporter=dot` | **PASS — 124/124**: 121 invalid route cases, missing-provider-key control, and declared/streamed 413 controls. Spies cover DB, model, reader, checkpointer, compiler/graph stream, nodes, tools, and SSE construction. |
| `npx vitest run tests/compiler-prompt-integration.test.ts --reporter=dot` | **PASS — 3/3** after final restoration; captures actual compiled `BaseMessage[]`, abort signal, extraction, answer bound, and fallback. |
| `npx vitest run tests/api-schemas.test.ts tests/agent-api.test.ts tests/agent-route-f06.test.ts tests/workflow-import.test.ts --reporter=dot` | **PASS — 50/50 across 4 files**, including original empty-`stateFields` agent/schema fixtures and import controls. |
| Controlled temporary `synthesizer.v3` → `synthesizer.v2` compiler-import mutation, then `npx vitest run tests/compiler-prompt-integration.test.ts --reporter=dot` | **EXPECTED RED — 1 failed / 2 passed** at the captured child-prompt assertion. The v3 file was restored byte-for-byte and the final test rerun passed **3/3**; this proves R02-AC4 sensitivity on the final test. |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm test -- --reporter=dot` | **PASS — 49 files, 975/975 tests**. Existing auth/origin/size/rate/revision/autosave/secret/HITL/export/persistence/sanitized-error regressions are included. Nonfatal pre-existing `THREE.Material` warnings remain noted below. |
| `npm run build` | **PASS** — Next.js 15.5.31; compilation, type/lint checks, static generation, and API routes succeeded. |
| `npm run test:e2e` | **PASS — 30/30 Chromium tests in 8.7 minutes**. This is not a live-provider, physical-GPU, or comprehensive accessibility evaluation. |
| `git diff --check` | **PASS** |

Initial focused red runs exposed the reviewed shallow-validation/prompt-wiring failures before the fixes. One early agent harness failure came from a global `ReadableStream` proxy counting unrelated streams; it was replaced with the explicit stream-factory seam, not treated as a product regression.

### Acceptance evidence map

| Criterion | Local evidence and remaining gate |
| --- | --- |
| **R01-AC1** | **PASS (local):** shared default-derived builders and adversarial matrices cover applicable null/missing/type/enum/non-finite/bound/duplicate/reference/unknown cases across nested room, note, resource, task, item, fairy, workflow node/edge/state-field, chat/step/tool/suggestion/update/receipt/HITL, resume, and image contracts. Workflow import reuses the deep workflow schema and has separate envelope/import controls. |
| **R01-AC2** | **PASS (mocked route):** 124/124 agent boundary tests return bounded 400 JSON before prohibited side effects, including without a provider key; declared and streamed oversize bodies remain separate 413 responses. |
| **R01-AC3** | **PASS (temporary SQLite):** every one of the 212 manor route matrix cases proves zero save/write calls and complete prior-snapshot/revision read-back. Bounded-issue and 500/501-chat controls also preserve prior data. |
| **R01-AC4** | **PASS (tested fixtures):** default manor/workflow, full browser agent shape, optional/nullable fields, HITL/resume, suggestions/updates/receipts, historical no-op updates/links, and representative legacy fixtures round-trip without schema stripping. Exactly 500 chats persist without truncation. Real-user snapshot inventory is **NOT RUN**. |
| **R01-AC5** | **PASS (phase-final local regression suites):** the Phase 1 975-test unit/integration run, build, and 30-test Chromium E2E run are green; later combined-tree results are recorded separately in §9. |
| **R01-AC6** | **PASS (explicit policy):** unknown keys are rejected rather than silently stripped at strict route/domain/reset/workflow boundaries; declared import-envelope metadata policy is tested below. |
| **R02-AC1 / AC2** | **PASS (captured mocked model input):** production graph execution composes the v3 hint-first and transparent-AI child instructions exactly once; adult system input is byte-identical to the established v2 adult base and has no child layer. |
| **R02-AC3** | **PASS (local):** actual extraction calls, untrusted-room delimiters/escaping, answer bound, abort-signal forwarding, update extraction, and extraction-failure fallback are asserted; existing HITL/interrupt/resume and suggestion suites remain green. |
| **R02-AC4** | **PASS (executed mutation):** the final integration test fails against a temporary v2 rollback and passes after byte-identical v3 restoration. |
| **R02-AC5** | **NOT RUN:** live-provider tutoring/safety quality and exact deployed model/temperature evaluation require an approved credential and test plan. No real credential was used or recorded. |

### Compatibility, unknown-field, and bounded-error policy

- Manor PUT, agent POST, reset, and nested persisted/domain objects use strict objects. Unknown keys fail closed instead of disappearing through Zod or route sanitization. Existing version-floor, theme fallback/validation, optional-top-level-default, revision CAS, and autosave behavior remain intact.
- Legacy empty `workflow.stateFields` remains valid and round-trips for manor/agent because those routes previously accepted it and the compiler does not consume that metadata. Missing `stateFields` remains invalid. Workflow import deliberately retains its pre-existing non-empty (`min(1)`) rule; the distinction is tested rather than hidden by changed fixtures.
- Workflow import accepts a bare workflow or an envelope containing only `schema`, `exportedAt`, `workflow`, and `rooms`. The declared envelope metadata is not persisted workflow data under the existing importer; unknown envelope keys and unknown keys inside the workflow are rejected. Envelope `rooms` remains metadata, not a second persisted room snapshot.
- Optional and nullable values remain distinct. Historical chat receipts may reference deleted rooms and empty-change updates remain intact; active item/workflow references are checked where the application defines those semantics. A stale contextual `activeRoomId` retains the existing manor-overview fallback.
- Route validation issues use fixed safe messages, at most **20 issues**, and paths capped at **160 characters**; raw identifiers, prompts, room contents, exceptions, and stacks are not echoed. Transport limits remain **5,000,000 bytes** for manor PUT and **2,000,000 bytes** for agent POST, with separate 413 behavior. Chat history remains capped at **500** without truncation.

### Phase 1 files changed

- `lib/application/dto/manor-state.ts` **new** — shared deep domain/workflow/chat schemas, semantic reference checks, bounds, legacy compatibility, and compile-time domain-contract checks.
- `lib/application/dto/schemas.ts` — shared route/import/reset boundaries, strict agent/resume/image contracts, and explicit workflow-envelope parsing.
- `lib/application/dto/validation-issues.ts` **new** — bounded, content-free validation issue serialization.
- `lib/adapters/agent-event-stream.ts` **new** — narrow SSE construction seam for zero-side-effect proof.
- `app/api/manor/route.ts` — deep parsed DTO use and safe bounded 400 issues before persistence.
- `app/api/agent/route.ts` — inferred deep DTO use, safe bounded 400 issues, and pre-side-effect stream seam.
- `lib/application/workflow/compile.ts` — production synthesizer import changed only from v2 to v3.
- `tests/deep-request-cases.ts` **new** — default-derived valid builders and shared agent/manor adversarial matrices.
- `tests/deep-request-validation.test.ts` **new** — schema/route/import/compatibility/read-back/bounds evidence.
- `tests/agent-request-side-effects.test.ts` **new** — real agent route zero-side-effect and 413 matrix.
- `tests/compiler-prompt-integration.test.ts` **new** — compiled model-input, adult-equivalence, bounds, signal, extraction, and fallback evidence.
- `tests/api-schemas.test.ts` — complete valid nested fixtures, strict-reset unknown-key coverage, and legacy empty-`stateFields` compatibility.
- `tests/agent-api.test.ts` — complete default-derived valid agent fixture.
- `tests/agent-route-f06.test.ts` — complete nested fixture while retaining the original empty-`stateFields` compatibility case.
- `docs/change-requests/CR-001-child-safe-truthful-foundation.md` — actual Phase 1 status, policies, evidence, and remaining gates.

### Remaining NOT RUN items and open risks

- **Live provider:** tutoring quality, child-safety quality, provider retention behavior, and exact production model/temperature evaluation — **NOT RUN (no approved credential/test plan)**.
- **Hardware/art:** physical-GPU FPS and final art review — **NOT RUN (no approved identified hardware/art review)**. Software/browser render checks are not physical-GPU evidence. The nonfatal `THREE.Material` warnings and R-08 work remain out of scope.
- **Accessibility/user evidence:** comprehensive WCAG contrast, assistive-technology, keyboard/mobile coverage beyond the executed E2E subset, and user feedback — **NOT RUN**.
- **Real legacy data:** production/user snapshot inventory and any needed versioned preservation/recovery decision — **NOT RUN**. Q-01 is resolved only for the tested fixtures/policy above.
- **Pre-existing suggestion ceiling mismatch:** compiler and persisted chat schemas allow eight suggested tasks, while `agent-output.ts` retains its existing six-task output cap. This Phase 1 did not change either ceiling or prove end-to-end delivery of seven/eight suggestions; review that pre-existing mismatch separately rather than claiming it is fixed.
- **CI and later phases:** hosted Actions verification and R-04 through R-09 remain **NOT RUN / gated / out of scope**. R-03 environment-specific items are listed separately in §9. No R-ID is marked Accepted/Complete.

**Current handoff:** see §9 for the R-03 implementation and verification record. Phase 1 and R-03 both require owner review through the normal reviewed Git process; neither result authorizes R-04–R-09. If real legacy snapshots conflict with the tested strict policy, stop for the Q-01 versioned preservation decision rather than dropping data.

## 9. R-03 implementation and verification record

**Status:** the five-decision R-03 plan is implemented with Phase 1 and prepared for owner review; local gates pass and owner review/acceptance is **PENDING**. ADR-0001 remains **Proposed/PENDING**, R-04–R-09 implementations are untouched, and no R-ID is marked Accepted/Complete.

- **Branch / base:** `arena/a942ca9b-fairly-brain-manor`; original implementation base `3af750e4ae7628e3e2dafd5bf54976ef2ec3b1f5`.
- **Git state:** fetched Phase 1 commit `7f447a35aee9f46a4298083fcf3fa66c5178aa44` is the child of the original base and the parent for the combined Phase 1 + R-03 review commit. Under the owner's explicit commit/push instruction, that combined tree is to be pushed as a fast-forward update to this branch and PR #8; after the push, the current PR head, rather than the historical Phase 1 hash, is authoritative for final R-03 review. No merge, ADR/R-ID acceptance, or R-04–R-09 authorization is inferred. Later Git actions require separate explicit instruction.
- **Evidence scope:** mocked provider/route boundaries, real compiled graphs with scripted models, temporary SQLite/libSQL files, and local Chromium. These are not hosted migration, live-provider, provider-retention, physical-GPU, or comprehensive accessibility results.
- **Hosted assurance:** the [proposed hosted-verification plan](./CR-001-hosted-verification-plan.md) records required owner inputs, staging migration/rollback steps, synthetic live-provider cases, and copy-specific retention evidence. It is **NOT RUN** and does not authorize hosted or production action.

### R-03 executed verification

| Command / check | Result |
| --- | --- |
| `npm ci --legacy-peer-deps --no-audit --no-fund` | **PASS** — 595 packages installed from the lockfile; dependency manifests remained unchanged. |
| `npx vitest run tests/session-auth.test.ts tests/child-scope.test.ts tests/subagent-deepagent.test.ts tests/compiler-prompt-integration.test.ts tests/child-migration.test.ts tests/child-agent-route.test.ts tests/child-graph-integration.test.ts tests/workflow-graph.test.ts tests/agent-route-f06.test.ts --reporter=dot` | **PASS — 9 files, 100/100 tests**. Includes fixed-TTL sessions, tamper/scope matrices, strict DeepAgents filtering, fresh/legacy migration, real-graph resume, adult missing/malformed supervisor checkpoints, and genuine adult review controls. |
| `npx vitest run tests/agent-route-f06.test.ts tests/child-agent-route.test.ts tests/child-graph-integration.test.ts tests/workflow-graph.test.ts --reporter=dot` | **PASS — 4 files, 49/49 tests**. Directly asserts persisted reply propagation; completed/missing/malformed/wrong-kind rejection without another model call; and genuine review approval/rejection without rerunning earlier model nodes. The malformed adult fixture is written and read back through the real temporary checkpointer. |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm test -- --reporter=dot` | **PASS — 54 files, 1,037/1,037 tests**. Nonfatal pre-existing `THREE.Material` warnings remain. |
| `npm run build` | **PASS** — Next.js 15.5.31 compilation, type/lint validation, static generation, and all adult/child/session API routes succeeded. |
| `MANOR_API_TOKEN=local-playwright-manor-token npx playwright test --reporter=line` | **PASS — 38/38 Chromium tests in 8.5 minutes** on the final product/test tree. Includes 8/8 new transition/race tests and the real temporary-SQLite restart spec. The token is a non-production local test value, not a real credential. |
| `git diff --check` | **PASS** |
| Markdown relative-link, code-fence, and Mermaid-block validation across ten related current/historical documents | **PASS — 10/10 files** |

The first transition run had three locator/fixture failures (one chat panel intercepting Retry and two ambiguous parent-button selectors), not a product assertion failure. The fixtures were scoped/closed correctly and the rerun passed 8/8; the complete final suite then passed 38/38. An earlier typecheck run raced Playwright's `.next` regeneration and was rerun sequentially rather than counted as a product result.

### R-03 acceptance evidence map

| Criterion | Local evidence and remaining gate |
| --- | --- |
| Server-derived roles and tamper resistance | `session-auth` proves signed claims, role substitution/tamper/expiry rejection, fixed eight-hour/seven-day lifetimes, cookie attributes, and fail-closed configuration. Child route/scope tests reject anonymous, adult-only, expanded-room/workflow/consent/history, and fresh-client-thread requests before prohibited side effects. Picture denial without adult identity causes no compiler call or metadata row. |
| Minimum default content and tools | Real route/compiler/checkpointer integration keeps a private adult sentinel in the adult DB while proving its absence from model inputs, projected SSE, and decoded checkpoint tuples. Strict DeepAgents tests capture actual bound/filtered tools and deny forged `task`, `read_file`, `write_file`, and `vfs_read` calls without saved-VFS reads. Only the approved default room reaches the reader/model. |
| Direct-API and HITL resume restrictions | Cross-session resume returns 404; client-selected fresh thread IDs and review/malformed request resumes return 400. Real adult route/checkpointer tests cover missing and deliberately malformed persisted supervisor interrupts, completed/wrong-kind controls, genuine review approval with a note, rejection, and wrong-kind preservation without additional model invocations. Real-graph child restart tests prove the reply reaches the router after re-entering the persisted interrupt; completed-thread controls prove no additional router/subagent/synthesizer invocation. Browser tests prove the child resume body contains only thread ID and bounded supervisor answer fields. |
| Honest parental policy | README, `.env.example`, `AGENTS.md`, this CR, and ADR-0001 name the shared-token/session assurance, no-account/no-age-verification limit, fixed scope, and lack of a complete safety guarantee. Arithmetic friction is not used as authentication. |
| Persistence and deletion limits | Temporary fresh/legacy migration tests pass with sentinel preservation and repeated bootstrap. Mocked deletion failure preserves metadata/cookie and retry deletes live rows/checkpoints; expiry cleanup retains live rows and retries failures. Copy now states the conditional vision gate and fixed metadata expiry/request-driven checkpoint cleanup. External retention remains **NOT VERIFIED**, not claimed erased. |
| UI/save/run isolation | The 8 transition tests cover failed session/adult hydration, child save isolation, stale SSE/run locks, logout failure, bounded resume, forged review interrupts, adult HITL save conflicts, and late reset responses. The full 38-test browser run also covers mobile, restart, diagrams, smoke, planning, profile, and render-budget regressions. Comprehensive accessibility remains **NOT RUN**. |
| Live safety/privacy | **NOT RUN.** Local scope/output tests do not establish live-model tutoring quality, child safety, provider compliance, or production retention. The capability must not be called comprehensively child-safe on this evidence. |

### R-03 file groups

- **Sessions / HTTP:** `lib/adapters/session-auth.ts`, `lib/adapters/http-guard.ts`, `app/api/session/route.ts`, `app/api/parent/session/route.ts`, `app/api/child/session/route.ts`, `app/api/child/agent/route.ts`, `app/api/agent/route.ts`, `app/api/planning/route.ts`, and adult-only manor/profile route guards.
- **Scope / graph / projection:** `lib/application/child-scope-contract.ts`, `lib/application/workflow/child-scope.ts`, `lib/application/child-default-state.ts`, `lib/application/child-event-projection.ts`, `lib/application/child-safety.ts`, `lib/application/child-privacy-copy.ts`, `lib/application/child-request.ts`, `lib/application/workflow/supervisor-hitl.ts`, `lib/application/workflow/compile.ts`, `lib/adapters/vfs/manor-backend.ts`, and `lib/adapters/agent-event-stream.ts`.
- **Persistence:** `lib/db/child-threads.ts`, `lib/application/child-session-store.ts`, `lib/db/schema.ts`, `lib/db/index.ts`, `lib/ai/checkpointer.ts`, and additive `drizzle/20261218054617_child_session_threads/` migration files.
- **Browser:** `components/ManorApp.tsx`, `ParentalGate.tsx`, `FairyChatBox.tsx`, `KnowledgeDrawer.tsx`, `CustomizeDrawer.tsx`, `WorkflowDrawer.tsx`, and `FairyDrawer.tsx` for session hydration, fixed-scope requests, save/surface guards, acceptance-gated HITL, and stale completion protection.
- **Tests:** `tests/session-auth.test.ts`, `child-scope.test.ts`, `child-agent-route.test.ts`, `child-graph-integration.test.ts`, `child-migration.test.ts`, `subagent-deepagent.test.ts`, `compiler-prompt-integration.test.ts`, `workflow-graph.test.ts`, `agent-route-f06.test.ts`, explicit-auth updates to existing route/schema tests, `tests/e2e/test-config.ts`, `auth-helpers.ts`, `child-transitions.spec.ts`, and explicit-auth updates to the four historical E2E specs.
- **Current-state docs/config:** `.env.example`, `README.md`, `AGENTS.md`, `docs/prompts.md`, this CR, the [proposed hosted-verification plan](./CR-001-hosted-verification-plan.md), and `docs/adr/0001-child-safe-truthful-learning.md`. Historical supersession notes/append-only decisions are in `docs/review/20261218-five-lens-review.md`, `execution-plan.md`, and `decision-ledger.md`. Phase 1 files are listed separately in §8; the combined owner-review tree contains both phases.

### R-03 remaining NOT RUN items and next handoff

- **Hosted/real data:** hosted Actions, real-user persistent/hosted database migration, and production snapshot inventory — **NOT RUN**. Only temporary fresh/legacy SQLite and local restart evidence exists.
- **Live provider:** live model/SSE behavior, exact deployed model/temperature, tutoring and safety/privacy quality — **NOT RUN (no approved credential/test plan)**.
- **Retention/erasure:** provider retention/deletion, SQLite WAL, backups, replicas, browser localStorage/IndexedDB, and cross-database failure atomicity in a real deployment — **NOT VERIFIED**. Explicit deletion is not a global erasure receipt; cookie clearing is not credential revocation.
- **Other phases:** comprehensive accessibility/assistive technology, physical-GPU/art review, and R-04–R-09 — **NOT RUN / gated / untouched**.

**Next handoff:** after the requested push, the owner reviews the combined Phase 1 + R-03 tree on PR #8 and this evidence, then records acceptance or requested changes through the normal reviewed Git process. Before any deployment claim, complete the owner inputs and separately authorize the exact actions in the [hosted-verification plan](./CR-001-hosted-verification-plan.md). Do not start R-04–R-09 automatically; later Git actions also require separate explicit instruction.
