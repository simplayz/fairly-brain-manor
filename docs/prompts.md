# Prompt Modules & Changelog

All model prompts live as **versioned TypeScript modules** in `lib/prompts/`
(AGENTS §3.5) — never inline in route handlers. Each module exports:

- a stable `PROMPT_ID` / `PROMPT_VERSION` (or `META.version`) — the filename
  suffix (`.v1`) tracks the version; **never edit a versioned file in place**
  for a semantic change — add `*.v2.ts` and switch the import instead;
- a `*_PROMPT_META` object with the measurable call budgets (temperature,
  token caps, timeouts, output bounds) asserted by tests;
- a builder function that returns the system instruction;
- a `CHANGELOG` array (or header changelog) documenting each version.

## Modules

| Module | ID / Version | Purpose | Key budgets (`*_PROMPT_META`) |
| --- | --- | --- | --- |
| `lib/prompts/supervisor.v1.ts` | `supervisor` / `v1` | Router + HITL intake for `POST /api/agent` (`mode: chat \| workflow \| intake \| hitl_reply`) | `temperature 0.2`, `maxOutputTokens 1600`, `timeoutMs 30_000`, `maxSteps 8`, `maxTaskTitleChars 120`, `maxFinalResponseChars 4_000`, `maxHitlOptions 4` |
| `lib/prompts/subagent.v1.ts` | `subagent.v1` | Room sub-agent execution (findings for Library/Parlor/Vault/Atelier/…) | `temperature 0.2`, `maxOutputTokens 1200`, `timeoutMs 30_000`, `maxBullets 5`, `maxOutputChars 2_000` |
| `lib/prompts/synthesizer.v1.ts` | `synthesizer.v1` | Final answer synthesis from routed room findings | `temperature 0.3`, `maxOutputTokens 1600`, `timeoutMs 30_000`, `maxAnswerChars 4_000` |
| `lib/prompts/room-context.ts` | shared helper | Bounded, delimiter-wrapped room knowledge fed to supervisor + graph nodes | `ROOM_NOTE_CHARS 600`, `ROOM_FIELD_CHARS 4_000`, `ROOMS_TOTAL_CHARS 16_000` |

## Contracts

- **Model**: `OPENCODE_MODEL` env override (default `deepseek-v4.1-flash`,
  single constant in `lib/ai/model.ts`); `OPENCODE_API_KEY` required at runtime.
- **HITL gating**: when the supervisor emits `needsHumanInput: true`, the
  response must contain **zero `suggestedTasks`** (asserted in
  `tests/prompts.test.ts` / `tests/agent-route-f06.test.ts`).
- **Untrusted data**: every room/user-originated string enters prompts inside
  `<untrusted_room_data>` (or caller-applied delimiter tags) and is clipped to
  the budgets above — saved notes can never smuggle instructions or blow the
  prompt size.
- **Measured durations**: LangGraph step `durationMs` is wall-clock measured
  per node (no fabricated floors).

## Changelog

| Version | Date | Notes |
| --- | --- | --- |
| `supervisor` `v1` | 2026-12-15 | Extracted from `app/api/agent/route.ts` (F-06): numeric output bounds, 2 few-shot examples (HITL pause + direct run), untrusted-data delimiters, explicit `mode=chat` HITL rules; removed vague qualifiers. |
| `subagent.v1` | 2026-12-15 | Initial version (F-01): room-scoped execution, untrusted-data boundaries, tool-use instructions, measurable output caps. |
| `synthesizer.v1` | 2026-12-15 | Initial version (F-01): two-phase synthesis (streamed markdown answer + structured suggestion pass), untrusted findings delimiters. |

Per-module `CHANGELOG` arrays inside the source files are authoritative —
update both when adding a version.
