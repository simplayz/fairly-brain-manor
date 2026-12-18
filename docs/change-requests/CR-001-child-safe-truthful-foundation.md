# CR-001: Child-safe, truthful learning foundation

- **Status:** Proposed; **Phase 1 (R-01/R-02) is execution-ready**, later phases remain gated as noted.
- **Date (UTC):** 2026-12-18
- **Baseline:** `1f1bb5555980420f8577f3547449fc1a247853da`
- **Branch:** `arena/a1edb028-fairly-brain-manor`
- **Type:** Security / correctness / accessibility / learning-design / performance / CI
- **Architecture:** [ADR-0001](../adr/0001-child-safe-truthful-learning.md)
- **Evidence:** [Five-lens review](../review/20261218-five-lens-review.md)
- **Execution handoff:** [R-01/R-02 prompt](./CR-001-execution-prompt.md)

> This document proposes work; it does not record that the work has been implemented or approved. No application source has been changed by this change request. Live-model tutoring, physical-GPU performance, and comprehensive accessibility remain unverified.

## 1. Requested outcome

Make Storybook Manor safer and more truthful before adding engagement or visual complexity. A child should be able to choose one activity, try a task, receive an appropriate hint, understand the next step, reflect, and continue or stop—with readable controls, honest save/run state, minimal data sharing, and no requirement to operate a 3D camera.

Phase 1 has two concrete outcomes:

1. malformed nested API requests fail with **400 before prohibited side effects**;
2. the **production compiled workflow** uses the intended hint-first prompt composition, proven by inspecting actual model input.

## 2. Scope and phase gates

| Phase | IDs | Status | Reason / dependency |
| --- | --- | --- | --- |
| **1 — Contract foundation** | **R-01, R-02** | **Execution-ready** | Clear root causes; can be implemented with existing dependencies and mocked provider/DB boundaries. Stop if a migration or auth redesign becomes necessary. |
| **2 — Child trust and data scope** | **R-03** | **Blocked pending product/security decision** | Changes authorization and model-input scope; `AGENTS.md` requires pausing before changing the authentication/authorization model. |
| **3 — Truthful experience** | **R-04, R-05, R-06, R-07** | Proposed after Phase 1 | UI/state work is separable, but chat retention, milestone definitions, and cancellation semantics need explicit acceptance decisions. |
| **4 — Art and rendering** | **R-08** | **Blocked pending art/font approval and real-GPU baseline** | Core art direction and font assets should not change silently; current FPS evidence is software-only. |
| **5 — Continuous verification** | **R-09** | **Blocked pending owner quota decision** | CI is manually disabled for Actions quota; restoring triggers/enablement is an owner action. |

Phase numbering describes a safe delivery order, not a change to the R-ID priorities in the review.

## 3. Phase 1 — execution-ready requirements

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

## 4. Later requirements — proposed, not authorized by the Phase 1 prompt

### R-03 — Scoped Pip chat and honest parental policy (P0, gated)

**Required outcome:** child requests use the minimum necessary server-authorized room/tool/profile scope; clients cannot escalate by changing `kidMode`, room arrays, workflow, or consent flags. Privacy copy states what is sent, where it may persist, and what the parental gate does not protect.

**Acceptance criteria:**

- Server-derived child/adult context and explicit room/tool/profile allowlists are tested against tampered requests.
- Ordinary child activities do not send unrelated rooms, profile facts, adult workflow controls, or history by default; any exception is visible and separately consented.
- Direct API calls receive the same restrictions as the UI; HITL resume cannot grant new permissions.
- The parental policy names its actual assurance level. Arithmetic friction is not described as authentication or a complete safety boundary.
- Provider retention, chat/checkpoint persistence, IndexedDB, backups/WAL, and deletion limits are documented for the deployment.
- Live safety/privacy evaluation is performed before calling the capability child-safe.

**Gate:** product/security must approve the authorization and data-scope architecture before implementation.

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
| **Q-01** | If existing valid/legacy snapshots conflict with strict unknown-key or semantic validation, what versioned preservation/recovery policy is acceptable? | R-01 only if compatibility inventory finds a conflict; otherwise document the tested policy. |
| **Q-02** | What server-derived child role, room/tool/profile scope, parental assurance, retention, and deployment proxy model are required? | R-03 |
| **Q-03** | What non-destructive chat retention/export/archive behavior should occur at 500 messages, and what event increments an activity count? | R-04 cap/count portions |
| **Q-04** | Which observable learning events qualify as milestones, and which cancellation/rollback guarantees can the provider/checkpointer actually provide? | R-05 |
| **Q-05** | What art direction, font licenses/assets, and physical-GPU devices are approved? | R-08 |
| **Q-06** | What CI cadence and Actions/runner quota will the owner fund? | R-09 |

## 8. Completion evidence and handoff

**Current Phase 1 implementation evidence:** **NOT RUN — this is a documentation-only handoff; no Phase 1 application change or Phase 1 verification has been executed.**

Each implemented phase must update this CR with actual commands, exact pass/fail counts, files changed, and remaining NOT RUN items. Use the mandatory handoff format in `AGENTS.md` §6.4. Do not mark an R-ID complete solely because code or UI exists: its acceptance criteria and required environment-specific evidence must be attached.

**Immediate next handoff:** execute only R-01, verify the side-effect-free 400 boundary, then execute R-02 with the production model-input assertion using [CR-001-execution-prompt.md](./CR-001-execution-prompt.md).
