# ADR-0001: Validate before execution and make child tutoring truthful before adding engagement

- **Status:** Proposed / **PENDING owner acceptance** (the separately approved R-03 plan does not accept this ADR)
- **Date (UTC):** 2026-12-18
- **Reviewed baseline:** `1f1bb5555980420f8577f3547449fc1a247853da`
- **Scope:** Architectural direction for R-01–R-09; implementation authorization is limited to Phase 1 and the separately approved R-03 plan recorded in CR-001. R-04–R-09 remain unauthorized.
- **Evidence:** [Five-lens review](../review/20261218-five-lens-review.md)
- **Change record:** [CR-001](../change-requests/CR-001-child-safe-truthful-foundation.md)

## Context

Storybook Manor combines a child-facing React/Three.js experience with server-side LangGraph execution, broad room/workflow snapshots, SQLite persistence, streamed model output, and human-in-the-loop checkpoints. The current foundation is substantial, but the review found two immediate contract gaps:

1. Loose nested DTOs and downstream type casts allow malformed room/workflow data to reach graph execution. Probes returned HTTP 200 SSE errors; one malformed room payload started nodes before failing.
2. The production compiler imports `synthesizer.v2`, while direct tests exercise `synthesizer.v3`. Passing prompt-module tests therefore do not prove which instructions a compiled child run receives.

Additional experience gaps concern client-controlled child mode, broad context sharing, misleading offline/progress states, celebration on every `done`, missing run cancellation, modal focus/contrast, graph keyboard accessibility, camera-related SSE delays, limited render headroom, and manually disabled CI.

The product goal is not maximum engagement. It is a child's observable ability to choose and complete a real learning task with less friction, truthful feedback, privacy, and an easy way to stop.

## Decision drivers

- Child safety and privacy must not depend on honesty or correctness of browser-supplied flags.
- Schema-invalid client input is a 400-class contract failure, not an asynchronous execution failure; transport byte-cap violations retain their separate 413 contract.
- Tests must exercise production composition roots rather than only the modules they hope production uses.
- Persisted user data and full chat history must not be silently dropped during validation or cap enforcement.
- Learning feedback must represent actual attempts and outcomes, not mere clicks or stream completion.
- Every essential task needs keyboard, touch, text, and reduced-motion paths that do not require 3D camera skill.
- Visualizations must distinguish persisted fact, draft, suggestion, live state, and estimate.
- Three.js changes must preserve disposal, LODs, incremental updates, and desktop/mobile/software budgets.
- Live-model, physical-GPU, and assistive-technology claims require evidence from those actual environments.

## Decision

Adopt a **safety-and-truthfulness-first, incrementally verified architecture**:

1. **Validate deeply at shared API boundaries before side effects.** Use shared nested schemas for manor and agent requests, covering every field consumed downstream. Return 400 JSON for schema-invalid input before database writes, node execution, tool calls, SSE/graph stream creation, or model construction/calls; preserve 413 for transport byte-cap violations. Unknown-field handling must be explicit; schema strictness must never silently strip persisted data.
2. **Make production prompt wiring an integration contract.** The compiler shall compose the intended versioned prompts—currently `supervisor.v3` and `synthesizer.v3` with `child-mode.v2`—and tests shall capture messages sent through the compiled graph. Direct prompt-function tests remain useful but are insufficient.
3. **Treat child mode as a server-enforced trust boundary.** The approved R-03 plan derives child/adult privileges and permitted room/tool/profile scope on the server, minimizes model input with shipped default content, and describes the parental gate honestly. It selects the existing server token plus domain-separated signed cookies (`token-cookie`), not arithmetic friction, client role flags, external SaaS, per-user accounts, or age verification. This plan selection is recorded in CR-001 and does **not** constitute ADR acceptance or a live child-safety certification.
4. **Use an explicit learning and run-state model.** Support choose → try → hint → explain → reflect → milestone celebration → continue/stop. Loading, offline, saving, conflict, cancelled, failed, safe-fallback, and completed states must be truthful. Praise requires a genuine milestone, and Stop must have real cancellation semantics.
5. **Make data and graphs accessible and non-misleading.** Provide ordered text equivalents, keyboard operation, non-color cues, and explicit fact/draft/suggestion/live/estimate labels. Camera animation and other optional presentation work must not block SSE consumption or task completion.
6. **Declutter before adding rendering work.** Prefer clearer task flows, appropriately licensed self-hosted fonts, deterministic steady-state render tests, and warning cleanup over new geometry. Any core art-direction change remains separately gated.
7. **Restore evidence-producing CI with owner-controlled quota.** Use controlled clocks and explicit render readiness/steady signals. Manual or quota-limited jobs must be labeled rather than implied to run on every change.

### Request-boundary sequence

```mermaid
flowchart LR
    A[HTTP request] --> B{Shared deep validation}
    B -- Schema invalid --> C[400 JSON response]
    B -- Valid --> D[Compile authorized workflow]
    D --> E[Node, tool, model, and SSE execution]
    C --> F[No database write or graph side effects]
```

### R-03 selected boundary (plan approved; ADR still pending)

- **Default-only execution:** the child route accepts no client rooms, workflow, history, profile/consent flags, or review resume. It clones one of four shipped default rooms and fixes the graph and tool allowlist. Strict model-request tool filtering and an ephemeral subagent backend prevent DeepAgents built-ins from becoming a saved-VFS side channel.
- **Additive operational persistence:** `child_threads` stores only thread/session IDs, room, scope version/fingerprint, creation, and fixed seven-day expiry. It has no saved-room foreign key or message content. Checkpoints remain in the configured checkpointer store.
- **Checkpoint-derived resume:** both agent routes inspect `graph.getState()`; child resume additionally requires the same session/scope. The compiler re-enters the persisted supervisor `interrupt()` before its router model call, preventing a fresh decide call from bypassing and discarding the reply. Missing, malformed, completed, and kind-mismatched state fails closed.
- **Honest retention:** expiry cleanup is request-driven, not a background guarantee. Explicit deletion covers live metadata/checkpoints only and is not cross-database transactional. Cookie clearing is not credential revocation; WAL, backups, replicas, browser storage, and provider copies may remain. Hosted migration, provider retention, and live safety/privacy evaluation are **NOT RUN**.

## Alternatives considered

| Alternative | Decision | Rationale |
| --- | --- | --- |
| Patch only the two observed payloads | Rejected | It leaves other nested room, workflow, fairy, chat, HITL, and suggestion paths unsafe and encourages whack-a-mole fixes. |
| Keep loose DTOs and add more downstream casts/guards | Rejected | Casts do not validate runtime data and obscure the contract between API, compiler, and persistence. |
| Reject every unknown field without a compatibility analysis | Rejected for now | Default stripping or abrupt rejection can lose persisted fields or break valid legacy snapshots. Unknown-key policy must be explicit and tested. |
| Rely on direct `synthesizer.v3` unit tests | Rejected | The current suite passes while production imports v2. The production compiler's actual model input must be asserted. |
| Add a separate child prompt stack without integration tests | Rejected | It duplicates prompt logic and increases drift. Compose stable versioned modules and test the composition root. |
| Trust `kidMode` and the arithmetic gate as authorization | Rejected | Both are client-side signals/friction, not server-enforced permission. |
| Silently truncate chat at 500 messages | Rejected | It causes data loss. Cap behavior needs an explicit, non-destructive product policy. |
| Add more 3D geometry or engagement mechanics first | Rejected | It does not resolve task-completion, safety, truthfulness, or accessibility gaps and consumes limited render headroom. |
| Big-bang rewrite or new external auth/SaaS dependency | Deferred | The first increment can be a minimal, zero-new-dependency strangler change; materially different architectures need separate approval. |

## Consequences

### Positive

- Malformed input fails predictably before expensive or persistent work.
- One shared contract reduces drift among manor saves, agent execution, workflow import, and domain types.
- Prompt tests can detect production wiring regressions rather than giving false confidence.
- Children receive clearer state, less unnecessary data sharing, humane feedback, and non-3D ways to complete tasks.
- Performance and accessibility claims become tied to reproducible evidence.

### Negative / costs

- Deep schemas duplicate runtime knowledge already expressed in TypeScript and require bidirectional contract tests and disciplined updates.
- Existing persisted snapshots may contain previously tolerated invalid shapes. Tight validation needs a compatibility inventory and, if necessary, a non-destructive recovery/migration plan.
- The approved default-only child scope intentionally reduces cross-room answers and requires server-side snapshots rather than client-provided room arrays; saved/custom content is unavailable to scoped Pip even when an adult later hydrates it.
- Real cancellation may require provider/checkpointer semantics that cannot guarantee rollback of work already completed.
- Self-hosted fonts add binary assets, license obligations, and build/change-management work.
- Reliable CI consumes Actions minutes or alternative runner capacity.

### Mitigations

- Phase 1 began with R-01/R-02 only. R-03 required and received a separate five-decision plan approval before its auth/scope change and additive migration; that approval is not blanket authorization for later phases. No new heavy dependency or external auth SaaS was introduced. Art-direction and later-phase changes remain gated.
- Round-trip `DEFAULT_MANOR_STATE`, current browser payloads, optional fields, HITL data, suggestions, and legacy fixtures before tightening semantics.
- Keep full history and expose cap/conflict/offline states honestly; do not “fix” limits by deleting user content.
- Record live-model, real-GPU, and assistive-technology checks as NOT RUN until actually performed.

## Compliance and verification requirements

- Follow all invariants in `AGENTS.md`, especially persistence/schema synchronization, failed-GET autosave protection, secret handling, runtime validation, prompt versioning, HITL semantics, exporters, and 3D disposal/LOD/render budgets.
- R-01 acceptance requires adversarial route tests proving both the 400 response and zero prohibited side effects, plus valid-state round trips.
- R-02 acceptance requires a compiled-graph model-input assertion for child and adult runs, exactly-once child composition, and unchanged HITL/suggestion contracts.
- R-03 local evidence must prove direct-API tamper rejection, default-only model/tool scope, same-session checkpoint-derived resume/reply propagation, additive fresh/legacy migration, projected SSE, fail-closed UI transitions, and honest deletion/retention copy. Real hosted migration, live provider behavior/retention, and safety/privacy evaluation remain separate gates and are **NOT RUN**; execute only under the owner-approved [hosted-verification plan](../change-requests/CR-001-hosted-verification-plan.md), which is currently proposed rather than approved.
- Later phases require their own evidence and approvals; passing unit/E2E suites alone does not close live-model, physical-GPU, or comprehensive accessibility risks.

## Related documents

- [CR-001 — scope, acceptance criteria, and phase gates](../change-requests/CR-001-child-safe-truthful-foundation.md)
- [CR-001 execution prompt — R-01/R-02 only](../change-requests/CR-001-execution-prompt.md)
- [Hosted migration and live-verification plan — proposed / NOT RUN](../change-requests/CR-001-hosted-verification-plan.md)
- [Five-lens evidence and verification record](../review/20261218-five-lens-review.md)
