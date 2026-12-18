# Execution Prompt — CR-001 Phase 1 (R-01 and R-02 only)

Copy the contents of this file into a coding-agent task. This prompt authorizes **documentation-guided implementation of R-01 and R-02 only** when the user explicitly submits it. It does not authorize later phases, a branch change, commit, push, merge, or PR.

---

### Task Brief

- **ID / Reference:** CR-001 Phase 1 / R-01 + R-02 / ADR-0001
- **Type:** fix + refactor + test
- **Goal:** Make malformed nested manor/agent requests fail with 400 before any prohibited side effect, and make the production compiled child workflow use the intended `synthesizer.v3` / `child-mode.v2` composition with a real model-input integration assertion.
- **Baseline:** `1f1bb5555980420f8577f3547449fc1a247853da`
- **Current branch:** `arena/a1edb028-fairly-brain-manor`; stay on this branch.
- **In Scope:** R-01 shared deep request validation and route boundary tests; R-02 production compiler prompt wiring and compiled-model-input tests; actual Phase 1 evidence in CR-001.
- **Out of Scope:** R-03–R-09, authentication/authorization redesign, parental-policy redesign, chat retention changes, UI/art changes, cancellation, CI trigger changes, new SaaS/services, live-provider claims, physical-GPU claims, and unrelated cleanup/reformatting.
- **Constraints:** Follow `AGENTS.md` end to end. Prefer zero new dependencies. Do not create/switch/rename branches and do not commit, push, merge, close, or open PRs unless the user separately gives that explicit instruction. Preserve unrelated working-tree changes.
- **Git Action:** Leave all changes uncommitted on the current branch.

## 1. Required orientation and plan

1. Read `AGENTS.md` **end to end** before editing. Read:
   - `docs/review/20261218-five-lens-review.md`
   - `docs/adr/0001-child-safe-truthful-learning.md`
   - `docs/change-requests/CR-001-child-safe-truthful-foundation.md`
2. Run `git status --short --branch` and record the actual baseline. Do not overwrite or revert unrelated changes. If the baseline differs materially from the reviewed commit, re-verify every finding against current code before proceeding.
3. Use code over README/historical review claims. Re-read the exact current contents of:
   - `lib/types.ts`
   - `lib/application/dto/schemas.ts`
   - `app/api/agent/route.ts`
   - `app/api/manor/route.ts`
   - `lib/application/manor-use-cases.ts`
   - `lib/application/workflow/compile.ts`
   - `lib/prompts/supervisor.v3.ts`
   - `lib/prompts/synthesizer.v2.ts`
   - `lib/prompts/synthesizer.v3.ts`
   - `lib/prompts/child-mode.v1.ts`
   - `lib/prompts/child-mode.v2.ts`
   - relevant existing route/compiler/prompt tests and default data/fixtures
4. Inventory every nested field consumed by validation, sanitization, persistence, prompt construction, graph compilation, tools, HITL, and suggestion handling. Inventory current browser payloads and valid legacy/optional shapes before choosing unknown-key or semantic-validation policy.
5. **Before editing, present a concise plan** listing exact files to create/modify, contract/unknown-field decisions, side-effect test spies, compatibility fixtures, and verification commands. This plan is required because the change touches at least three files and API/prompt contracts.
6. **Stop and ask before coding** if the minimal safe fix requires a persisted schema migration, authentication/authorization redesign, new heavy/non-MIT/Apache dependency, external service, core art-direction change, or a materially different architecture. Do not silently expand scope.

## 2. R-01 — implement shared deep, side-effect-free validation

### Test first

Add focused adversarial tests against the current routes and run them before the fix. Confirm that they expose the current incorrect behavior (for example, expected 400 but actual 200 SSE error, or expected 400 but actual 500). Clean up any response readers/streams and use temporary SQLite files so red tests do not leak resources or data.

Include at least the reviewed regressions:

- agent `workflow.nodes=[null]`
- agent `rooms[0].notes=null`
- manor room with missing/null `notes`
- manor chat history above the existing 500-item boundary

Expand the matrix to every nested contract consumed downstream: null/missing/wrong-type fields, invalid enums, non-finite numbers, invalid optional/nullable values, oversized strings/collections, duplicate IDs, and dangling references where the application already defines referential semantics.

### Implementation requirements

1. Refactor/create shared deep runtime schemas under `lib/application/dto/` (or the smallest clean equivalent) for manor PUT, agent POST, and shared workflow structures. Reuse common node/edge/room/fairy/chat definitions rather than maintaining divergent copies.
2. Validate every field consumed downstream, including required nested arrays/objects, enum values, finite numbers, optional versus nullable fields, and current string/collection/byte bounds. Apply existing semantic rules consistently; do not invent unrelated new workflow restrictions without a compatibility decision.
3. Remove reliance on `as unknown as` casts that merely assert invalid parsed data is a richer domain type. Use schema-inferred types and practical compile-time bidirectional contract checks against `lib/types.ts`.
4. **Unknown keys require an explicit policy.** Do not allow Zod's default object stripping or route sanitization to silently omit persisted fields. Either reject unknown keys with a fully compatible versioned contract or preserve them according to a documented, tested policy. If current valid/legacy data cannot be preserved safely, stop and ask rather than dropping data.
5. For manor PUT, complete deep parsing before `saveManor` or any repository/DB write. Preserve version-floor behavior, revision CAS, theme validation, optional persisted fields, and generic sanitized errors.
6. For agent POST, complete deep parsing before model/reader/checkpointer construction, graph compilation/execution, node/tool activity, or SSE/graph stream creation. Schema-invalid nested input within transport limits must return **400 JSON**, not HTTP 200 followed by an SSE error. Preserve the existing rule that client validation errors are 400 regardless of provider-key configuration.
7. Return bounded field-path issues without raw exceptions, stack traces, secrets, room contents, or prompt contents. Schema-invalid nested input within transport limits returns 400; declared/streamed byte-cap violations retain 413. Keep existing origin/auth/size/rate-limit guards and their intended order.
8. Do not “fix” the 500-chat boundary by truncating history. R-04's client/cap policy is out of scope; this phase only ensures the existing server boundary rejects invalid input before writes.

### Required R-01 proof

- **Response contract:** every schema-invalid nested case within transport byte limits returns 400 JSON with a safe error shape; declared/streamed byte-cap violations retain 413 and their existing zero-model-construction proof.
- **Agent zero-side-effect contract:** spies prove zero database writes, graph compilation/execution, node starts, tool calls, SSE/graph stream construction, model construction, and model calls. Prove stream non-creation with an appropriate spy/seam; do not infer it only from status or response body.
- **Manor zero-write contract:** repository/DB spies prove no write; a follow-up temp-DB read proves the previous revision and all previous data remain intact.
- **Valid compatibility:** `DEFAULT_MANOR_STATE`, current browser agent payloads, default workflow, optional fields, HITL/resume data, suggestions/update suggestions/receipts, and representative valid legacy fixtures parse and round-trip without silent omission or truncation.
- **Unknown-field evidence:** tests show each unknown-field case is either rejected or preserved according to the documented policy; none disappears silently.
- **Regression suite:** existing auth/origin/size/rate-limit, sanitized-error, revision conflict, failed-GET autosave, HITL, exporter, and persistence tests remain green.

## 3. R-02 — wire and prove production `synthesizer.v3`

### Test first

Add a production-compiler integration test and run it against the current code. It must fail because the compiler currently imports `synthesizer.v2` / `child-mode.v1`, even though direct `synthesizer.v3` module tests pass.

Use the existing mocked-model harness where possible. A minimal valid `start → synthesizer → end` graph is acceptable to isolate the synthesizer without unrelated router/HITL behavior; run the existing full HITL/router suites separately. Capture the **actual `BaseMessage[]` and options passed to the model's `stream` method by `compileManorWorkflow`**, not merely the return value of a directly imported prompt builder.

### Implementation requirements

1. Change the production compiler to compose `synthesizer.v3`, preserving its stable v2 user prompt, suggestion extraction, untrusted-data delimiters, output budgets, and structured contracts.
2. Do not edit historical prompt files in place. Do not change prompt wording, temperature, max tokens, timeout, model ID, or safety/HITL behavior unless a separate versioned requirement is discovered; if one is necessary, stop and report it rather than hiding it in this wiring fix.
3. Assert for a compiled child run:
   - actual synthesizer system input contains the `child-mode.v2` hint-first tutoring rule;
   - actual input contains the transparent “AI helper” identity rule;
   - the complete v2 child instruction block occurs exactly once;
   - room findings retain their untrusted-data wrappers and the timeout signal is supplied.
4. Assert for a compiled adult run that the actual system input equals the established non-child base instruction and contains no child instruction layer.
5. Assert structured suggestion extraction and existing output/HITL/safe-fallback contracts remain unchanged. The test must be behaviorally sensitive to reverting the compiler to v2; a static import or `PROMPT_VERSION` check alone does not satisfy this requirement.
6. Keep the distinction explicit: mocked integration proves wiring only. It does **not** prove live-model tutoring quality, safety, factual correctness, or exact provider behavior.

## 4. Verification and evidence

Run targeted tests independently first, then all applicable checks sequentially to avoid the reviewed wall-clock/parallel-test flake:

```bash
npm run typecheck
npm run lint
npm test -- --reporter=dot
npm run build
npm run test:e2e
```

Also run the new targeted route/schema and compiler-integration test files separately and report their exact pass/fail counts. Use temporary SQLite paths and mocked provider/tool boundaries. Never put real credentials, private room contents, or provider responses into test snapshots or documentation.

For every check, report `PASS`, `FAIL`, or `NOT RUN (<exact reason>)`. Do not fabricate output. In particular:

- Live-provider evaluation remains **NOT RUN** unless an approved credential and test plan are actually available.
- Physical-GPU and comprehensive accessibility claims are outside this phase and remain **NOT RUN**.
- If the full E2E suite cannot run, say exactly why; do not substitute a source inspection and call it E2E.

After verification, update CR-001 Phase 1 with the actual files changed, commands, counts, compatibility/unknown-field decision, and remaining risks. Do not mark ADR-0001 Accepted or any later R-ID complete without explicit approval and evidence.

## 5. Definition of done

- R01-AC1 through R01-AC6 and R02-AC1 through R02-AC5 in CR-001 are satisfied with attached evidence.
- The new R-01 tests were observed failing for the old behavior and passing after the fix; the R-02 production-input test was observed failing against the old compiler wiring and passing after the fix.
- No prohibited side effect occurs for any malformed test case.
- No valid persisted field or chat message is silently dropped; no real credential or sensitive payload is logged.
- All applicable checks have honest results, the diff is limited to Phase 1, and unrelated changes are untouched.
- The final handoff uses the exact format below and names any follow-up finding left open.

## 6. Mandatory final handoff format

```markdown
## Handoff Summary
- **Task / Finding ID:** CR-001 Phase 1 / R-01 + R-02
- **Outcome:** <1–2 sentences stating what changed and what did not>
- **Branch / Base:** <actual current branch> @ <actual short SHA>

## Files Changed
- `path/to/file` — <concise reason, one line>

## Invariants & Budgets Checked
- Persistence / schema sync: <OK | N/A | Note>
- Security / validation / escaping: <OK | N/A | Note>
- UI / theme contrast / a11y: <OK | N/A | Note>
- 3D disposal / LOD / draw-call budget: <OK | N/A | Note>
- Prompt version / schema / HITL gating: <OK | N/A | Note>

## Verification
- `<command>` — `PASS` | `FAIL` | `NOT RUN (<reason>)`

## Open Risks & Next Handoff Step
- <Concrete remaining risk, live-model NOT RUN status, and next gated R-ID>
```
