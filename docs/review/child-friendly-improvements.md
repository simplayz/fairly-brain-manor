# Child-Friendly & Learning/Assistance Review — Storybook Manor

**Date:** 2026-12-17
**Reviewer role:** Prompt Technical Artist (art ↔ code bridge; prompt engineering, VFX, asset pipelines, perf budgets)
**Scope:** Make the app more child-friendly and make it *intuitively trigger* learning & assistance.
**Method:** Read-only source review of the prompt system, chat UI, default data, agent endpoint, and 3D/fairy layer.

> **Current follow-up:** P1–P10 foundations are present, but several do not yet meet the stricter child-mobile requirements. See the prioritized current gaps in [`20261217-child-friendly-next-steps-review.md`](./20261217-child-friendly-next-steps-review.md) and its copy-ready coding brief in [`child-friendly-next-steps-implementation-prompt.md`](./child-friendly-next-steps-implementation-prompt.md).

## Implementation Status

- **P1–P6 (MVP):** ✅ Shipped in PR #5 (`arena/702f63aa-fairly-brain-manor`). Kid prompts + greeting,
  versioned `child-mode.v1.ts` prompt layer, read-aloud TTS, first-run tour, advanced-controls toggle,
  and a safety output guard. `typecheck` + `lint` green.
- **P7–P8 (Phase 2):** ✅ Shipped (commit `f5f0330`, in PR #5). P7 wires the fairy's `happy` expression +
  sparkle burst to kid-win events (task/note accept, run completion) with a "Nice job! ✨" praise toast;
  P8 adds a "Big Text" comfortable-scale toggle + 44px `tap-target` on primary actions (send, starter
  chips, HITL approve, suggested-task/notes accept, dock floor switcher).
- **P9–P10 (Phase 2):** ✅ Shipped (this run, in PR #5). P10 = CSS-only ambient idle fairy nudges
  (kid-only, ≤1 per ~3 min, dismissible). P9 = multimodal drawing/photo input: `FairyChatBox.tsx`
  accepts PNG/JPG/WebP (≤5 MB) + SVG, shows a preview chip, and forwards the image to the agent;
  `app/api/agent/route.ts` appends the versioned `child-vision.v1.ts` instruction and forwards the image
  to a vision-capable model **only when `MULTIMODAL_MODEL` is set** — otherwise a graceful, never-crash
  text fallback (`CHILD_VISION_FALLBACK`) asks the child to describe the picture.

## Context

`Storybook Manor — 3D Second Brain` is a Next.js 15 / React 19 / Three.js personal-productivity "second brain": a 3D manor with a pixelfied fairy supervisor and LangGraph room sub-agents. The engineering is strong, but **every surface is written for adults** — productivity jargon, no onboarding, no read-aloud, no child-safety gate, and advanced power-user controls shown by default.

Verified absences (grep, no false positives):
- No onboarding / tour / wizard anywhere (`components/ManorApp.tsx` root state + hotkeys only).
- No `speechSynthesis` / TTS anywhere in `app|components|lib`.
- No `child|kid|safe|age|guardrail|parent|moderat` handling anywhere.
- `app/api/agent/route.ts` only rate-limits (20/min, lines 46/122); the LLM is open-ended with no age-appropriateness instruction or output moderation.
- Starter prompts and welcome message are productivity-only and jargon-heavy.
- Fairy already has `happy|curious|thinking|normal` states (`lib/types.ts:10`) but nothing drives `happy` from learning progress.
- Default-on advanced UI: LangGraph `WorkflowDrawer`, "Send selected-only", profile-permission checkboxes, "Human-in-the-Loop" cards.

## Prioritized improvements (highest value first)

| # | Improvement | Primary file(s) | Why it matters |
| --- | --- | --- | --- |
| **P1** | Replace adult starter prompts + welcome/greeting with playful, learning-oriented triggers | `components/FairyChatBox.tsx:55` (`STARTER_PROMPTS`), `lib/default-data.ts:972` (welcome), `lib/default-data.ts:811` (`DEFAULT_FAIRY.greeting`) | This is the literal *trigger* surface. Today it reads "Plan my week (ask me first)" / "Organize my Vault inbox links". Kids can't parse it, so they never engage. Swapping to "Help me with my homework" / "Tell me a fun fact" / "Make a story with me" both **intuitively triggers** interaction and **frames the fairy as a learning companion**. Pure data, zero engine risk. |
| **P2** | Add a versioned, child-friendly system-prompt / "Kid Mode" persona layer | New `lib/prompts/child-mode.v1.ts` (follow existing `PROMPT_ID`/`PROMPT_VERSION`/`CHANGELOG`/`buildXSystemInstruction` convention), injected into `supervisor.v2.ts`, `subagent.v2.ts`, `synthesizer.v2.ts`, `planning.v1.ts` | No concept of *audience* exists in the prompt architecture. A child-mode instruction layer (simpler vocabulary, encouragement, step-by-step explanations, curiosity follow-ups, refusals of unsafe/off-topic requests) is the biggest behavioral lever for "learning & assistance." Per repo rules: new versioned file, not edit-in-place. |
| **P3** | Add read-aloud / TTS for pre-readers | `components/FairyChatBox.tsx` + `components/MarkdownText.tsx` | A storybook fairy that *talks* is the most natural learning aid for early/non-readers. Use the built-in Web Speech API (no new dependency), child-appropriate voice + capped rate, one "🔊 Read" button per assistant message. |
| **P4** | First-run guided tour / discoverability | `components/ManorApp.tsx` (root state), `lib/default-data.ts` (welcome) | Kids won't know to click the fairy or a room. A short interactive tour (or animated fairy hints: "Tap me to talk", "Tap a room to see its notes") drives the learning loop. Also the place to choose Child / Grown-up mode at startup. |
| **P5** | Hide jargon-heavy advanced controls by default (progressive disclosure) | `components/FairyChatBox.tsx` (`Graph` button, "Send selected-only", two profile-permission checkboxes), `components/ManorApp.tsx` (dock), `components/WorkflowDrawer.tsx` | LangGraph editor, StateGraph export, HITL cards, and profile toggles overwhelm children and bury the simple "ask the fairy" path. Gate them behind an "Advanced / Grown-ups" toggle; relabel `Graph` → `Build a workflow`. UI-only, no engine change. |
| **P6** | Child content-safety / moderation gate on the agent endpoint | `app/api/agent/route.ts` (rate limit at 46/122) | Only a 20/min rate limit today; any child text goes to an open-ended LLM with no safety instruction or output moderation. Add (a) safety/refusal instruction in the Kid Mode prompt (P2) and (b) a lightweight output guard before streaming. Safety-critical and improves on-topic learning quality. |
| **P7** | Fire the encouragement loop from learning progress | `lib/three/fairy-avatar.ts` (states), `components/ManorApp.tsx` (`FairyExpression`) | `happy` state exists but nothing drives it. Trigger `happy` + sparkle burst + short praise when a kid asks, accepts a task, or finishes an activity. Cheap, high-impact reinforcement that makes assistance *feel good*. |
| **P8** | Larger text + 44px tap targets for touch / early readers | `app/globals.css`, `components/FairyChatBox.tsx` (`text-[11px]`,`[13px]`), drawers | 11px text and tight targets are hard for kids/touch. Add a global "comfortable" font-scale token and min 44px primary tap targets. Reduces mis-taps on destructive "Apply"/"Approve" actions. |
| **P9** | Playful visual input (drawing / photo) the fairy can "see" | `components/FairyChatBox.tsx` (SVG-only attach today), `app/api/agent/route.ts` | Kids express via pictures. Allow uploading a drawing/photo the fairy responds to — but needs a multimodal model path, so lower priority than P1–P6. |
| **P10** | Ambient, proactive fairy nudges | `lib/three/fairy-avatar.ts` (`roam`), `components/ManorApp.tsx` | Fairy roams but never speaks first. Timed hints ("Psst! Want a riddle?") create intuitive pull toward learning — depends on P1–P4 existing first. |

## Recommended sequencing

1. **MVP (child-usable + safe):** P1 → P2 → P3 → P6
2. **Discoverability + declutter:** P4 → P5
3. **Reinforcement + accessibility:** P7 → P8
4. **Richer interaction (optional):** P9 → P10

## Constraints to preserve (from existing repo conventions)

- Prompts live in **versioned files** (`lib/prompts/*.vN.ts`) with `PROMPT_ID`/`PROMPT_VERSION`/`CHANGELOG` — never edit inline.
- Keep the **untrusted-data delimiters** (`<untrusted_*>` / `<untrusted_room_data>`) intact; child mode adds instructions, does not remove boundaries.
- Do **not** regress the 3D rendering budgets (software-WebGL pacing, instancing, LOD) — child features are prompt/UX/safety only.
- Prefer built-in browser APIs (Web Speech) over new dependencies; keep bundle/token cost low.
