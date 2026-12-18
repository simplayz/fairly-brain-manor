# Storybook Manor — Five-Lens Review and Recommendations

- **Review date (UTC):** 2026-12-18
- **Repository:** `simplayz/fairly-brain-manor`
- **Branch / reviewed commit:** `arena/a1edb028-fairly-brain-manor` @ `1f1bb5555980420f8577f3547449fc1a247853da`
- **Review mode:** Read-only technical and experience review; no application source was changed.
- **Authority:** `AGENTS.md` and current source code. README and older review documents are historical context where they disagree with code.
- **Companion records:** [ADR-0001](../adr/0001-child-safe-truthful-learning.md) · [CR-001](../change-requests/CR-001-child-safe-truthful-foundation.md) · [Execution prompt](../change-requests/CR-001-execution-prompt.md)

> **Evidence boundary:** `PASS` below describes only the check named in that row. UI presence, TypeScript contracts, mocked model tests, and software WebGL do not prove live-model tutoring, child safety, physical-GPU performance, or comprehensive accessibility. Unavailable checks are marked **NOT RUN**; uncertain behavior is marked **NEEDS VERIFICATION**. Temporary screenshots and databases were disposable review artifacts and are not evidence files in this repository.
>
> **Post-review status (2026-12-18):** The findings below remain a historical snapshot of `1f1bb555…`. Phase 1 and the separately approved R-03 plan were later implemented on `arena/a942ca9b-fairly-brain-manor`; current local evidence and pending acceptance are recorded in [CR-001 §§8–9](../change-requests/CR-001-child-safe-truthful-foundation.md). Mandatory role-scoped sessions and explicit-auth browser fixtures supersede the local opt-out described in §7 and decision D-018. Hosted migration, live-provider/retention/safety evaluation, physical-GPU review, and comprehensive accessibility remain **NOT RUN**; see the [proposed hosted-verification plan](../change-requests/CR-001-hosted-verification-plan.md).

## 1. Executive verdict

Storybook Manor has a **strong technical foundation**: a real LangGraph runtime, versioned prompts, transactional persistence with revision checks, bounded rendering tiers, sanitized diagram paths, and a substantial unit/browser suite. The reviewed commit passed typecheck, lint, build, 285 sequential unit tests, and 30 Playwright tests; `npm audit` reported zero known vulnerabilities at review time.

The branch is **not yet evidenced as child-safe, fully accessible, or tutoring-complete**. The highest-risk gap is not visual polish: malformed nested API data can reach execution and produce an HTTP 200 SSE error after work has started. The production compiler also bypasses the newer hint-first synthesizer composition even though direct prompt-module tests pass.

**Recommendation:** improve a child's observable ability to complete a real task with less friction and better understanding before adding spectacle or engagement mechanics. Preserve this learning loop:

**choose → try → hint → explain → reflect → celebrate a genuine milestone → continue or stop**

Do not introduce shame, pressure, streaks, loss aversion, hidden scoring, or attention optimization. Safety, truthful state, data integrity, and accessible task completion are release gates; 3D decoration is not.

## 2. Prioritized recommendations

| ID | Priority | Recommendation | Observable acceptance outcome |
| --- | --- | --- | --- |
| **R-01** | **P0** | Introduce shared, deep, fail-closed request parsers for manor and agent payloads. | Every schema-invalid nested request within transport byte limits returns **400 JSON before any database write, node start, tool call, SSE/graph stream, or model construction/call**; existing byte-cap 413 behavior remains intact and valid current snapshots round-trip without silent field loss. |
| **R-02** | **P0** | Wire the production compiler to `synthesizer.v3` and test the actual compiled model input. | A compiled child run receives the hint-first, transparent-AI `child-mode.v2` layer exactly once; adult output remains unchanged; HITL and suggestion contracts remain intact. |
| **R-03** | **P0 / gated** | Scope Pip chat to the minimum necessary room data and replace the casual parental friction with an honest, server-enforced policy. | Child requests cannot select broader rooms, tools, profile access, or adult mode by editing client input; the UI states what is shared and what the gate does and does not protect. Exact authorization design requires product/security approval. |
| **R-04** | **P1** | Make loading, offline, saving, conflict, and chat-cap states truthful. | A child never sees “Ready to learn” or incremental progress when no request can be sent; failed saves remain visibly unsaved; the 500-message server cap is handled explicitly without silently truncating history. |
| **R-05** | **P1** | Celebrate genuine milestones only and provide real run cancellation. | Safe fallbacks, errors, and mere stream completion do not trigger praise; Stop cancels the client request and propagates cancellation to server/model work where supported, with an honest final state. |
| **R-06** | **P1** | Repair dialog focus management, target sizes, copy truncation, and contrast. | Focus enters and remains inside modal dialogs, Escape/return behavior is predictable, all text meets WCAG AA, and primary child actions remain usable by keyboard/touch at 360×800. |
| **R-07** | **P1** | Make chat graphs truthful and operable without camera skill; decouple camera animation from SSE consumption. | Keyboard and screen-reader users get an equivalent ordered text representation and state labels; mobile graphs fit and preserve order; a 900 ms camera move never delays later events or results. |
| **R-08** | **P2 / gated** | Declutter and self-host fonts before adding geometry; make render tests steady-state aware. | Task-critical UI is clearer, font loading does not depend on a third-party runtime request, consecutive steady frames remain within budget, and disposal/material warnings are resolved without regressions. Art-direction changes need explicit approval. |
| **R-09** | **P2** | Restore reliable, quota-aware CI. | Push/pull-request quality gates run when the owner enables them, timing assertions use controlled clocks, render checks use explicit steady signals, and required/manual jobs have documented quota expectations. |

**Best next action:** implement **R-01**, prove the side-effect-free 400 boundary with adversarial route tests, then hand off **R-02** with a production-compiler model-input assertion. The accompanying execution prompt is intentionally limited to these two items.

## 3. Lens 1 — Child-centered frontend UX

### What is already strong

- `components/ChildLauncher.tsx` provides short activity choices and a clear **Ask Pip** action; `app/globals.css` defines 18 px child body copy and 60 px primary targets.
- The 360×800 Playwright coverage checks launcher overflow, target sizes, hidden adult controls, sound persistence, parental gates, privacy notice, picture approval, and rapid-submit locking.
- Back/Home controls are visible, advanced controls are hidden by default, and reduced-motion CSS exists for child surfaces and praise/nudge animations.
- Privacy disclosure and parent approval occur before the tested first send and picture send paths.

### Findings and experience evidence

1. **Modal keyboard behavior is not yet accessible.** In sampled browser probes, the parent and privacy dialogs initially retained focus outside the dialog and Tab escaped to external controls or `BODY`. `aria-modal="true"` alone does not implement focus entry, trapping, restoration, or Escape behavior.
2. **Some sampled color pairs fail WCAG AA.** Calculated contrast included **1.07:1** for the Twilight workflow title and approximately **3.58:1** for a common green-button label. These are sampled pairs, not an exhaustive all-theme audit.
3. **Offline/progress feedback can mislead.** An offline probe still displayed **“Ready to learn”**, disabled Send, and clicking Homework incremented the activity count to 1 without a send. This conflates choosing an activity with completing or attempting one.
4. **Small-screen copy needs simplification.** Captures showed duplicate welcome/Parent headers, truncated `Rea…`, and platform-specific missing emoji glyphs. Essential meaning must not depend on emoji or truncated labels.
5. **A stuck-save browser reproduction remains NEEDS VERIFICATION.** Source inspection shows explicit save labels and protection against autosave after failed initial GET, but the reviewed probes did not prove every stuck-save/reload/conflict experience.

**Recommendation:** R-04 and R-06 first; then complete keyboard/touch task journeys at 360×800 in all five themes, with reduced motion, muted audio, no WebGL, and screen-reader checks. A child must be able to finish a task without 3D camera skill.

## 4. Lens 2 — Learning-game loop and tutoring

### What is already strong

- `lib/prompts/child-mode.v2.ts` contains measurable hint-first tutoring, short-response bounds, transparent AI identity, privacy rules, and two examples.
- `lib/prompts/supervisor.v3.ts` composes that newer child layer; the agent route imports `CHILD_MODE_SAFE_REPLY` through `child-mode.v2` and applies a best-effort output backstop.
- Read-aloud, activity choices, review-before-apply suggestions, and continuation/stop controls support a humane learning loop. No streak or loss-aversion mechanic was found in the reviewed child path.

### Findings

1. **The production synthesizer bypasses the newer composition.** `lib/application/workflow/compile.ts` imports `supervisor.v3` but `synthesizer.v2`; the latter composes `child-mode.v1`. `tests/child-mode-v2.test.ts` imports `synthesizer.v3` directly, so its “wired into both active workflow prompt callers” test does not inspect the production compiler's actual model input.
2. **Celebration is not evidence of learning.** `components/ManorApp.tsx` calls `celebrate()` on every SSE `done`, including the safe fallback path. Activity counts likewise record selection, not necessarily an attempt or milestone.
3. **Cancellation is absent from the searched client run path.** No client run `AbortController` was found; model timeout signals are not a user-facing Stop control.
4. **Broad context conflicts with data minimization.** Launcher-originated chat ultimately sends the current rooms and workflow through `handleRunAgent`; ordinary child questions can therefore use broader context than the visible prompt suggests.
5. **Tutoring quality is NOT RUN with a live model.** Prompt text and mocked contracts cannot establish age appropriateness, factual correctness, hint quality, or safety in provider responses.

**Recommendation:** R-02, then R-03 and R-05. Evaluate real tasks with a consented test account and approved provider: a learner without an attempt receives a small hint rather than a finished homework answer; after an attempt, Pip explains and checks understanding; ordinary questions do not force a quiz; a child can stop without pressure.

## 5. Lens 3 — Truthful graph and data visualization

### What is already strong

- Chat xyflow diagrams are parsed, bounded, read-only visualizations; the adult workflow editor is a separate surface.
- Original graph JSON remains visible, labels render as text, and diagram download/edit paths have validation and review constraints.
- Planning/reflection drafts require explicit send; selected-only planning uses a separate route. Task/note suggestions require review and idempotent receipts. These paths were source-inspected, not live-model tested.

### Findings

1. **A chat graph is not execution proof.** It must not imply that nodes ran, tools succeeded, or data was saved unless a separate runtime event establishes that fact.
2. **Keyboard/text equivalence is incomplete.** Sampled graph nodes were non-focusable `DIV`s. Original JSON is available, but no friendly ordered text alternative and keyboard node navigation were evidenced.
3. **State semantics need to be explicit.** Persisted fact, draft, suggestion, live state, and estimate must be visually and textually distinct, with non-color cues. Offline/save copy currently undermines that distinction.
4. **Camera animation delays result processing.** The client awaits **900 ms per `node_start`** while consuming SSE, delaying subsequent events and the final result. Animation should be driven independently from stream parsing.
5. **Mobile fit/order and real edge states need verification.** Succeeded, failed, paused, draft, and suggested states must not be inferred from topology alone.

**Recommendation:** R-07. Provide an ordered list such as “Draft → Suggested → Running → Succeeded/Failed/Paused,” expose it to keyboard and assistive technology, fit mobile graphs without requiring pinch/zoom, and keep camera movement optional and non-blocking.

## 6. Lens 4 — Three.js art and performance

### What is already strong

- The repository defines desktop, mobile, and software-WebGL budgets, LOD tiers, batching, disposal rules, software pacing, and cached desktop static shadows.
- Unit render-budget tests and browser profile tests exist; the reviewed sequential unit suite and Playwright suite passed.

### Measured evidence and limits

| Probe | Result | Interpretation |
| --- | --- | --- |
| Software WebGL steady scene | **37,430 triangles / 58 calls** | Within the 60,000 / 80 software budgets for that sampled scene. |
| Forced-desktop tier, eight consecutive steady frames | **225,614 triangles / 174 calls**, identical across samples | Within 250,000 / 180, leaving **24,386 triangles / 6 calls** headroom. Renderer identity was forced; this was still software rendering. |
| Initialization/shadow sample | **378,260 triangles / 279 calls** | Excluded from the steady-state claim; demonstrates why initialization and steady state must be distinguished. |
| SwiftShader frame pacing | Roughly **3.3–3.5 seconds/frame** in the consecutive-frame probe | **Not a physical-GPU FPS benchmark.** A separate forced-desktop screenshot attempt timed out after 30 seconds. |

- The fixed **350 ms** desktop E2E wait is not robust under slow rendering. `__manorRendererInfo.render.frame > 20` is not proof of steady manor frames because environment/precompute work advances the same counter.
- `tests/render-budgets.test.ts` emitted non-failing Three.js material warnings for undefined `map`, `emissive`, and `bumpMap`. `matStd` in `lib/three/manor-builder.ts` is the source candidate; isolated reproduction is **NOT RUN**.
- A desktop resource failure was attributed to the external Google Fonts CSS request; system-font fallback rendered. This is not evidence of a universally clean network console or universal font failure.

**NOT RUN:** physical-GPU frame rate, final art-direction judgment, comprehensive visual comparison across devices, and isolated material-warning reproduction.

**Recommendation:** R-08. Remove nonessential visual competition, self-host appropriately licensed fonts, expose an explicit steady-render signal, assert several consecutive steady frames, and reproduce/fix material warnings before adding geometry. Do not trade away disposal, LODs, incremental updates, or render budgets.

## 7. Lens 5 — Safety, privacy, and data integrity

### What is already strong

- Routes have origin/auth/size guards, agent rate limiting, top-level runtime schemas, payload bounds, and generic server errors.
- Initial failed GET does not arm autosave; revision conflicts pause saving. Planning-route isolation, output/link guards, profile consent, and HITL semantics were source-inspected.
- A malformed 501-chat manor PUT returned **400**; a missing-room-`notes` PUT returned **500** with the generic `Failed to save manor database.` A follow-up GET confirmed revision 1, one existing chat message, and original notes intact, evidencing rollback for that probe.
- `npm audit` reported **0 vulnerabilities** at review time. This is not proof that no exploitable issue exists.

### Findings and adversarial probes

1. **Nested validation is shallow.** `lib/application/dto/schemas.ts` uses loose nested room/workflow/chat records and the manor route casts them to domain types. The agent route similarly casts parsed data to its internal interface.
2. **`workflow.nodes=[null]`** returned **HTTP 200 with an SSE `error`**, not a pre-execution 400.
3. **`rooms[0].notes=null`** started nodes before the same SSE `error`. These probes used a dummy provider key and failed before provider invocation; no live model was called.
4. **Child mode is client-supplied.** `kidMode` is accepted from the request and hard-coded by the client. The arithmetic parental gate is casual friction, not server authorization. **Exploit impact beyond that source/probe evidence is NEEDS VERIFICATION.**
5. **History limits disagree.** The server accepts at most 500 chat messages, while reviewed client append paths do not enforce that cap. Actual stuck-save browser reproduction is **NEEDS VERIFICATION**; history must never be silently truncated.
6. **Deployment caveats remain.** The app has shared-token/local opt-out authentication rather than user accounts; external provider retention, SQLite backups/WAL, IndexedDB, logs, and checkpoints require an explicit deployment privacy policy.

**Recommendation:** R-01 immediately; R-03 only after an explicit child-data and authorization decision; R-04/R-05 for honest client behavior. Do not weaken secret handling, failed-GET autosave protection, runtime validation, prompt versioning, HITL semantics, exporters, or persistence synchronization while fixing these gaps.

## 8. Verification record

These are results from the completed review, not checks rerun while writing this document.

| Check | Result |
| --- | --- |
| Dependency install: `npm ci --legacy-peer-deps --no-audit --no-fund` | **PASS** — 595 packages in 27 s; npm emitted an `eslint@9.39.1` deprecation warning. |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run build` | **PASS** — Next.js 15.5.31; reported 428 kB first-load JS for `/`. |
| Sequential `npm test -- --reporter=dot` | **PASS — 46 files / 285 tests in 34.68 s** |
| `npm run test:e2e` | **PASS — 30/30 in 9.3 minutes**, one worker |
| Isolated `tests/agent-route-f06.test.ts` Vitest run | **PASS — 21/21 in 5.78 s** |
| `npm audit` | **PASS — 0 reported vulnerabilities** at review time |
| Initial concurrent verbose unit run | **284/285**; one wall-clock duration assertion failed: `expected 211 to be less than 80`. The isolated file and later sequential suite passed. Treat as a likely timing flake, not a confirmed product regression; use a controlled clock. |
| Final repository status after review | Clean on `arena/a1edb028-fairly-brain-manor`; temporary review captures deleted and review servers stopped. |

### Explicitly not run or not established

- **Live-provider tutoring, safety, factual quality, exact production model/temperature evaluation:** **NOT RUN — no live provider credential was available.** Dummy-key probes exercised only failures before provider invocation.
- **Physical-GPU FPS and final art review:** **NOT RUN — no real GPU was available.** SwiftShader/forced-tier results above are software measurements only.
- **Comprehensive screen-reader, keyboard-only, reduced-motion, muted-audio, no-WebGL, and all-five-theme audits:** **NOT RUN.** Targeted browser probes and existing E2E coverage do not replace these audits.
- **Isolated Three.js material-warning reproduction:** **NOT RUN.**
- **Actual stuck-save browser reproduction and exploit impact of client-controlled child/parent mode:** **NEEDS VERIFICATION.**

## 9. Invariants for every follow-up change

- Keep `lib/types.ts`, defaults, Drizzle schema, raw SQL/DDL migrations, DB read/write, manor route, and serializers synchronized for any persisted-field change.
- Never arm autosave after a failed initial GET; never overwrite after offline load failure; never silently omit persisted fields or truncate chat history.
- Return 400 for malformed/invalid input, keep payload bounds, sanitize 500 responses, and never expose provider/database credentials.
- Preserve prompt version/changelog discipline, untrusted-data delimiters, explicit model budgets/timeouts, output schemas, and code-enforced HITL behavior.
- Maintain WCAG AA contrast, keyboard/touch completion, obvious exit, reduced motion, readable child copy, and non-3D task completion.
- Distinguish persisted fact, draft, suggestion, live state, and estimate with text and non-color cues.
- Preserve Three.js disposal, LODs, incremental updates, context-loss handling, and all desktop/mobile/software render budgets.
- Report every unavailable check as **NOT RUN** with its exact reason; never invent model responses, benchmarks, screenshots, or user feedback.

## 10. Handoff

- **Files changed by the original review:** None.
- **Files changed by this documentation handoff:** This review, ADR-0001, CR-001, and its execution prompt.
- **Next implementation:** R-01, then R-02 using [CR-001](../change-requests/CR-001-child-safe-truthful-foundation.md) and the [execution prompt](../change-requests/CR-001-execution-prompt.md).
- **Decision required before later work:** R-03 authorization/privacy policy and R-08 art-direction/font approach; owner approval for R-09 Actions usage.
