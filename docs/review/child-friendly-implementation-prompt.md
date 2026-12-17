# Implementation Prompt — Child-Friendly & Learning/Assistance MVP

> **How to use:** Copy the block below verbatim as a single prompt to the implementation agent.
> It is self-contained: it states the goal, the required skills, the exact files/lines to change,
> the hard constraints, the execution order, and the definition of done. No further clarification needed.

> **Status:** Shipped (PR #5, branch `arena/702f63aa-fairly-brain-manor`, commit `ddd6a9a`). Covers
> P1–P6: kid prompts + greeting, versioned `child-mode.v1.ts` prompt layer, browser read-aloud (Web Speech
> API), first-run tour, advanced-controls toggle, and a safety output guard. `typecheck` + `lint` green.

---

## PROMPT START (copy everything between the rules)

```
You are implementing a child-friendly MVP for "Storybook Manor — 3D Second Brain",
a Next.js 15 / React 19 / Three.js personal-knowledge app with a pixelfied fairy
supervisor and LangGraph room sub-agents. The app is currently written for adults.
Your job: make it child-friendly and make it INTUITIVELY TRIGGER learning & assistance,
with MINIMUM interaction and MINIMUM tokens. Do not over-engineer. Ship the MVP only.

GOAL (MVP scope = P1→P6 from the review):
1. Replace adult starter/welcome text with playful, learning-oriented triggers.
2. Add a versioned child-mode prompt layer that simplifies language, encourages,
   explains step-by-step, sparks curiosity, and REFUSES unsafe/off-topic requests.
3. Add read-aloud (TTS) for assistant messages using the built-in Web Speech API.
4. Add a short first-run tour / discoverability hints.
5. Hide advanced power-user controls by default behind an "Advanced / Grown-ups" toggle.
6. Add a child content-safety instruction + lightweight output guard on the agent route.

REQUIRED SKILLS: TypeScript, React 19, Next.js App Router (client components, 'use client'),
prompt/instruction design. You do NOT need to touch Three.js, the 3D manor, or shaders.

HARD CONSTRAINTS (do not violate):
- Prompts live in VERSIONED files under lib/prompts/ (pattern: *.vN.ts with
  PROMPT_ID, PROMPT_VERSION, CHANGELOG, buildXSystemInstruction). NEVER edit existing
  prompt files in place — add a new file lib/prompts/child-mode.v1.ts and wire it in.
- Preserve the existing untrusted-data delimiters (<untrusted_*>, <untrusted_room_data>).
  Child mode ADDS instructions; it must not strip boundaries or change the JSON schema
  the supervisor already returns.
- Do NOT regress 3D rendering budgets (software-WebGL pacing, instancing, LOD).
- Prefer built-in browser APIs. Use the Web Speech API for TTS — NO new npm dependency.
- Keep text responses concise and child-appropriate; do not add new UI libraries.
- Runnable in this repo: `npm run typecheck` and `npm run lint` must pass.

EXACT CHANGES (file → what to do):

A. lib/default-data.ts
   - Line ~811 DEFAULT_FAIRY.greeting: change to a warm, kid-friendly line that invites
     questions/learning (e.g. "Hi! I'm Pip. Ask me anything, and we'll explore it together!").
   - Line ~972 welcome chatHistory message: rewrite to 2-3 short sentences telling a child
     to TAP THE FAIRY to talk and TAP A ROOM to see its notes. No "LangGraph"/"workflow" words.

B. components/FairyChatBox.tsx
   - Line ~55 STARTER_PROMPTS: replace the 3 adult prompts with 3-4 child-learning triggers,
     e.g. "Help me with my homework", "Tell me a fun fact about space", "Make up a story with me",
     "Teach me something new". Keep keys/logic identical.
   - Add a per-assistant-message "🔊 Read aloud" button (uses window.speechSynthesis; pick a
     child/neutral voice; cap rate at ~0.95; cancel on unmount/new message).
   - Wrap the "Graph" button, "Send selected-only" button, and the two profile-permission
     checkboxes in an {showAdvanced && (...)} guard driven by a new state
     `const [showAdvanced, setShowAdvanced] = useState(false)` plus a small
     "Advanced ▾ / Grown-ups" toggle in the header. Default OFF.

C. lib/prompts/child-mode.v1.ts  (NEW FILE — follow the repo's versioned prompt pattern)
   - Export PROMPT_ID='child-mode', PROMPT_VERSION='v1',
     CHANGELOG=[{version:'v1',date:'2026-12-17',notes:'Child-friendly instruction layer'}],
     and `buildChildModeInstruction(enabled: boolean): string`.
   - When enabled, return a block instructing the model to: use simple words a 10-year-old
     understands; be warm, encouraging, and patient; break explanations into short numbered
     steps; end with one curiosity follow-up question; and REFUSE/redirect any request that is
     unsafe, scary, violent, sexual, or asks for personal/private info (reply kindly, offer a
     safe alternative). Keep it a single appended instruction, not a schema change.
   - Wire it into lib/prompts/supervisor.v2.ts buildSupervisorSystemInstruction (append when
     child mode is on) and pass the flag from components/ManorApp.tsx → FairyChatBox → agent call.

D. components/ManorApp.tsx
   - Add `kidMode` state (default true) + a one-time first-run tour: on mount, if no
     localStorage 'manor.tourDone', show a 3-step overlay ("Tap the fairy to talk",
     "Tap a room to open its notes", "Ask anything — Pip will help you learn!") with a
     "Got it!" button that sets the flag. Keep it dismissible and CSS-only, no lib.
   - Pass kidMode down to FairyChatBox and into the agent request payload.

E. app/api/agent/route.ts
   - Read `kidMode` from the request payload. When true, append the child-mode safety
     instruction to the system prompt (import from lib/prompts/child-mode.v1.ts) and add a
     lightweight output guard: before returning streamed/structured output, reject if the
     text contains clearly unsafe keywords (small allow/deny scan) — on match, return a safe
     canned child message instead. Keep the existing 20/min rate limit unchanged.

EXECUTION ORDER (do in this sequence to minimize rework):
1) A (data text) — instant, no risk.
2) C (new prompt file) — pure addition.
3) E (route wiring + guard) — depends on C.
4) B (starter chips + TTS + advanced toggle) — UI, depends on nothing else.
5) D (tour + kidMode state + prop plumbing) — depends on B/C for the flag.

DEFINITION OF DONE:
- `npm run typecheck` and `npm run lint` pass.
- Default load shows kid-friendly greeting + 3-4 playful starter chips + a first-run tour.
- Clicking a starter chip or typing sends kidMode=true; responses use simple, encouraging
  language and refuse unsafe requests gracefully.
- Every assistant message has a working "🔊 Read aloud" button (no new dependency).
- "Graph", "Send selected-only", and profile-permission checkboxes are hidden unless the
  "Advanced / Grown-ups" toggle is on.
- Agent route rejects obviously unsafe child output with a safe message.
- No change to 3D rendering, shaders, or performance budgets.

OUT OF SCOPE (do NOT build): multimodal image input, ambient proactive nudges, font-scale
tokens, encouragement animation wiring beyond what's specified. Note them as follow-ups only.
```

## PROMPT END

---

### Notes for the human reviewer

- This prompt is intentionally **token-tight**: it names exact files/lines, the versioned-prompt
  convention, and a single execution order, so the implementing agent won't need to ask questions
  or explore the repo broadly.
- MVP stops at **P6**. P7–P10 (encouragement animations, larger fonts/tap targets, drawing input,
  ambient nudges) are listed as out-of-scope follow-ups to keep the first change small and shippable.
- All prompt work stays additive (`child-mode.v1.ts` + wiring) so it can be A/B'd against the
  existing adult prompts without risk.
