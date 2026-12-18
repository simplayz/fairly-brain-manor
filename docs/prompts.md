# Prompt Modules & Changelog

Prompts are versioned TypeScript modules under `lib/prompts/` (AGENTS §3.5). For a semantic change, add a new version, switch the production import, document the change and test the resulting model messages. Existing older modules remain for compatibility and historical tests. The exact exported metadata and changelog format varies by module; inspect the source before editing.

## Active modules

| Module | Purpose | Selected bounds |
| --- | --- | --- |
| `supervisor.v3.ts` | Active workflow routing/HITL prompt; composes child-mode.v2 over the stable, bounded v2 prompt | Metadata: 30 s, 1,600 output tokens, 8 steps, 4 HITL options; manifests can truncate |
| `subagent.v2.ts` | Room subagent instructions; warns that tool results are untrusted | Metadata: 30 s, 1,200 output tokens, 2,000 output characters |
| `synthesizer.v3.ts` | Active final-answer prompt; composes child-mode.v2 over the bounded v2 answer and suggestion contracts | Metadata: 30 s, 1,600 output tokens, 4,000 answer characters; extraction room context capped at 6,000 characters |
| `room-context.v2.ts` | Escaped room summaries and model findings for workflow prompts | 4,000 characters per complete room wrapper, 16,000 aggregate characters |
| `planning.v1.ts` | Stateless selected-only planning system instruction | 4,000 response characters; request message is limited separately |
| `child-mode.v2.ts` | Active child-friendly instruction layer: simpler language, hint-first homework tutoring, transparent AI identity, and warm safety redirects; appended without changing schemas or `<untrusted_*>` delimiters | Appended for legacy adult `kidMode` and server-derived scoped Pip; a client flag is not authorization. Pairs with the route-level `CHILD_MODE_SAFE_REPLY` backstop |
| `child-mode.v1.ts` | Historical child-mode instruction layer retained for compatibility and the safe-reply constant | Not imported by active workflow prompts |
| `child-vision.v1.ts` | Child vision instruction layer (P9): guidance when a child shares a drawing/photo, plus `CHILD_VISION_FALLBACK` text used when no vision model is configured | Requires the relevant child mode and an `image`; scoped Pip also requires adult identity. Image bytes are forwarded only when `MULTIMODAL_MODEL` is set |

`supervisor.v2.ts` and `synthesizer.v2.ts` are retained as immutable historical prompts; `supervisor.v1.ts`, `subagent.v1.ts`, `synthesizer.v1.ts` and `room-context.ts` are also retained but are not active workflow imports. The shared `createChatModel` configuration defaults to OpenCode Go `deepseek-v4.1-flash`, temperature 0.2, 1,600 max tokens, 30-second provider timeout and no retries; prompt metadata does not by itself prove a provider applies every per-role setting. `OPENCODE_API_KEY` is required. The child-mode.v2 production-model evaluation is **NOT RUN** because no approved live credential/test plan has been used; live provider behavior has not been verified. The [hosted-verification plan](./change-requests/CR-001-hosted-verification-plan.md) defines the required synthetic-data, exact-model, human-review, and retention evidence and is itself **NOT RUN**.

## Boundaries and contracts

- The supervisor's current goal is an instruction, while configurable values and room context have separate data wrappers. Configured node instructions are intentionally instructions, not neutral reference data.
- Model-facing workflow tool results are escaped, enclosed in `<untrusted_tool_data>` and limited to 8,000 characters including the wrapper. Separately bounded original results can persist in review logs, chat or checkpoints. Legacy tools and supervisor context can access broader data than room-scoped VFS tools.
- Escaping, wrappers and prompt text are defense in depth: they do **not** guarantee resistance to prompt injection, prevent hallucinations or establish factual grounding. Review suggestions before accepting them.
- Selected-only planning sends the entire reviewed composer message and a fixed prompt to the configured provider, without workflow, tools, profile, rooms, checkpoints or conversation history. It does not schedule reminders or execute actions.
- Workflow API node and graph budgets apply per stream and reset on resume; subagent tool-call budgets apply per execution. See README for exact limits and caveats. HITL interruptions use the persisted checkpointer. Supervisor resume re-enters the checkpoint-derived interrupt before the router call; genuine adult review approve/reject and wrong-kind/missing/malformed resume controls are covered separately. Scoped Pip accepts only same-session supervisor resume, never client-supplied review resumes or expanded permissions. Profile permissions require explicit per-message consent and node configuration.
- `durationMs` records measured wall-clock node duration. Structured output and HITL contracts are tested with mocked models; do not report a live model evaluation as passed without running one.

## Version history

| Module | Change |
| --- | --- |
| `supervisor.v3` | Composes child-mode.v2 over supervisor.v2 while preserving its output contract, HITL rules, model budgets, and untrusted-data boundaries. |
| `supervisor.v2` | Escapes and bounds configurable identity, workflow labels/manifests and HITL values; retained as a historical prompt. |
| `subagent.v2` | Explicitly treats tool results as untrusted reference data. |
| `room-context.v2` | Escapes delimiter characters and preserves complete tags under truncation. |
| `synthesizer.v3` | Composes child-mode.v2 over synthesizer.v2 while preserving its answer bounds, structured suggestion pass, and untrusted-data boundaries. |
| `synthesizer.v2` | Adds task/note update suggestions and bounded room context (room ids + exact existing titles) to the structured extraction pass; every entry is still re-validated server-side. |
| `planning.v1` | Adds a fixed instruction for stateless selected-only planning and reflection. |
| `supervisor.v1`, `subagent.v1`, `synthesizer.v1` | Original extracted workflow prompt versions; retained in the repository. |
| `child-mode.v2` | Adds hint-first homework tutoring, measurable child-readable bounds, AI identity transparency, and warm safety redirects. |
| `child-mode.v1` | Initial child-friendly layer; retained for history and the shared `CHILD_MODE_SAFE_REPLY` fallback. |
| `child-vision.v1` | Initial child vision layer: `CHILD_VISION_FALLBACK` plus `buildChildVisionInstruction()` for shared drawings/photos; paired with the `MULTIMODAL_MODEL` gate in the adult and scoped-child agent routes. Scoped Pip additionally requires adult identity. |
