# Implementation Prompt — Child-Friendly Phase 2 (P7–P10)

> **How to use:** Copy the block below verbatim as a single prompt to the implementation agent.
> It is self-contained: goal, skills, exact files/lines, hard constraints, execution order,
> and definition of done. No further clarification needed.

> **Status:** Shipped (PR #5, branch `arena/702f63aa-fairly-brain-manor`). P7–P8 landed in commit `f5f0330`;
> P9 (multimodal drawing/photo input, `MULTIMODAL_MODEL`-gated with text fallback) and P10 (ambient idle
> fairy nudges) landed in commit `d068294`. `typecheck` + `lint` green.

---

## PROMPT START (copy everything between the rules)

```
You are implementing Phase 2 of child-friendliness for "Storybook Manor — 3D Second Brain"
(Next.js 15 / React 19 / Three.js). Phase 1 (P1–P6) already shipped: kid prompts, a versioned
child-mode prompt layer (lib/prompts/child-mode.v1.ts), read-aloud TTS, a first-run tour, an
advanced-controls toggle, and a safety output guard. Your job now: ship P7–P10 to make the app
reward learning and pull kids back in, with MINIMUM interaction and MINIMUM tokens. Do not over-engineer.

GOAL (Phase 2 scope = P7–P10):
7. Fire the fairy's existing 'happy' expression (and sparkle burst) from kid learning wins.
8. Larger, more readable text + 44px tap targets for touch / early readers.
9. Playful visual input: let a child upload a drawing/photo the fairy can "see" and respond to.
10. Ambient, proactive fairy nudges when idle (e.g. "Psst! Want to hear a riddle?").

STATUS CARRIED IN (already done in this branch — do NOT rebuild):
- P7: components/ManorApp.tsx has `celebrating` state + `celebrate()` (guarded by kidMode),
  `fairyExpression` includes `celebrating ? 'happy'`, and celebrate() fires on task/note accept
  and on the agent 'done' event. lib/three/fairy-avatar.ts shows sparkles on `isHappy`.
- P8: app/globals.css has `.text-comfortable` (scales text-[10..13px] up) and `.tap-target`
  (min 44px). ManorApp has `comfortableText` state + a "Big Text" dock toggle applying
  `text-comfortable` to the root, and tap-target is on the send button, starter chips, HITL
  approve, suggested-task accept, and the tour button.

REQUIRED SKILLS: TypeScript, React 19, Next.js App Router (client components), Three.js (P7/P10
only), prompt/instruction design (P9). You do NOT need to touch the 3D manor shell for P8/P9.

HARD CONSTRAINTS (do not violate):
- Prompts live in VERSIONED files under lib/prompts/ (PROMPT_ID/PROMPT_VERSION/CHANGELOG). Never
  edit existing prompt files in place — add a new file (e.g. lib/prompts/child-vision.v1.ts) and
  wire it in. Keep the untrusted-data delimiters (<untrusted_*>) intact.
- Do NOT regress 3D rendering budgets (software-WebGL pacing, instancing, LOD).
- Prefer built-in browser APIs; avoid new npm dependencies unless a multimodal model truly needs one.
- `npm run typecheck` and `npm run lint` must pass.

EXACT CHANGES (file → what to do):

P7 (verify, do not redo): confirm `celebrate()` also triggers on the "Prepare planning draft" /
reflection actions and on accepting a suggested UPDATE, if those paths exist. If a kid-win path
does not yet celebrate, add `celebrate()` there (guard with kidMode already inside celebrate()).
Also add a < 1.5s praise micro-toast ("Nice work! ✨") near the chat when celebrating, reusing the
existing error/status banner styling (do not add a new UI library).

P8 (verify, do not redo): ensure `.tap-target` is also on the suggested-note "Save note" button and
the HITL "Skip" button in components/FairyChatBox.tsx, and on the dock floor switcher buttons in
components/ManorApp.tsx. Confirm `.text-comfortable` does not break the tour/dialog layout.

P10 (ambient nudges): in components/ManorApp.tsx, add an idle timer: if no agent run, no tour, and
no chat input for ~45s while kidMode is on, show a small non-blocking hint bubble near the fairy
(e.g. a 1–2 sentence curiosity prompt). Auto-dismiss on any interaction (send, click, keypress).
Keep it CSS-only, no new deps; reuse existing theme tokens. Do not spam — once per idle period,
with a cooldown so it shows at most every ~3 min.

P9 (visual input — HIGHEST effort, gate behind capability):
- components/FairyChatBox.tsx: replace the SVG-only attach with a broader image attach that also
  accepts png/jpg/webp (validate type + size ≤ 5MB, client-side). Send the image as a base64/data
  URL OR upload to the existing storage adapter (lib/adapters/glb-storage.ts pattern) — choose the
  simpler path that the route already supports.
- app/api/agent/route.ts: when kidMode AND an image is attached, include it in the model call only
  if the configured model supports vision (guard with an env flag MULTIMODAL_MODEL=1 or similar;
  if unset, reply with the safe CHILD_MODE_SAFE_REPLY-style message: "I can't see pictures yet, but
  I can still help with words!"). Do not hard-fail.
- lib/prompts/child-vision.v1.ts (NEW, versioned): instruction telling the model to describe what
  it sees in a kid-friendly, encouraging way and connect it to learning (e.g. "What did you draw?
  Tell me about it!"). Append only when an image is present.
- If no multimodal model is available in the environment, mark P9 as a documented no-op stub and
  skip the model call (still accept the upload + friendly text fallback).

EXECUTION ORDER: P7 verify → P8 verify → P10 build → P9 build (gated). Build P9 last because it
needs a vision-capable model and is the riskiest.

DEFINITION OF DONE:
- `npm run typecheck` and `npm run lint` pass.
- P7: every kid-win path (accept task/note/update, finish a run, prepare a plan) shows the happy
  fairy + sparkles + a brief praise toast in kid mode; adults unaffected.
- P8: "Big Text" toggle scales readable text; primary actions meet ≥44px tap targets.
- P10: idle kids see a gentle, dismissible nudge at most every ~3 min; it never blocks the UI.
- P9: child can attach a drawing/photo; with a vision model it is described in a kid-friendly way,
  otherwise a friendly text fallback is shown. No new dependency required for the fallback path.
- No 3D-budget regression; child-mode prompt layer and safety guard remain intact.

OUT OF SCOPE: new accounts/parental dashboards, localization, persistence of accessibility prefs
across devices. Note these as follow-ups only.
```

## PROMPT END

---

### Notes for the human reviewer

- This prompt is the canonical Phase 2 spec. P7 + P8 were already implemented in the same branch
  (see `docs/review/child-friendly-improvements.md` status), so an agent running this prompt should
  **verify** those rather than rebuild them, then implement **P10** and **P9**.
- P9 is intentionally gated: it requires a vision-capable model, so it ships with a safe text
  fallback when none is configured (no hard failure, no forced dependency).
- All prompt work stays additive/versioned (`child-vision.v1.ts`) so it can be A/B'd without risk.
