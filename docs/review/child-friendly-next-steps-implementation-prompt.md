# Copy-Ready Implementation Prompt — Child-Friendly Mobile Follow-Up

> **Status:** The child-UX brief is implemented in PR #6 on `arena/3e2d5c6a-fairly-brain-manor`. The mobile 3D budget follow-up and the desktop built-in-fairy LOD0 cap are implemented and verified; see the companion [follow-up review](./20261217-child-friendly-next-steps-review.md). The requirements below remain the acceptance criteria for the child-UX scope.

## PROMPT START

Act as a senior child-centered React/Next.js, TypeScript, accessibility, browser-speech, privacy, and test engineer. In `simplayz/fairly-brain-manor`, implement the prioritized follow-up below for the 360×800 child experience.

### Context and working rules

The app already has Pip, four learning starters, a short tour, tap-to-read Web Speech, a narrow output guard, Big Text, a 44px target class, nudges, celebrations, and image input. Improve these foundations; don't rebuild them.

1. Read `AGENTS.md` and the companion review. Verify current branch/status, then inspect only the target files below and their immediate callers; re-check code before editing. Briefly list planned files, contracts, and checks before editing, as required by `AGENTS.md`.
2. Work autonomously; do not ask preference questions. Use the fixed decisions here. If truly blocked, finish independent work and report the exact blocker.
3. Make the smallest cohesive changes. No unrelated refactor, new dependency, source dump, branch switch/create, commit, push, or PR.
4. Preserve agent JSON/HITL contracts, API schemas, and all `<untrusted_*>` delimiters. Use mocks for API/UI tests. For prompt edits, follow `AGENTS.md`'s production-model/temperature evaluation rule; if credentials are unavailable, mark the evaluation `NOT RUN` with the reason (never request credentials).

### Fixed decisions

- Child mode remains the default. “Grown-ups” launches a randomized two-digit addition gate; no one-tap bypass. Successful access is in-memory only and clears when the parent panel closes. Keep the safety prompt active.
- Keep the manor, Pip, and 3D art; do not edit Three.js geometry. Add large 2D child choices so starting does not require finding, dragging, or zooming the scene.
- Keep existing SQLite/libSQL, `ManorState`, chat history, auth, and APIs unchanged. Store only child preferences/activity progress and a preset animal avatar in localStorage. Do not request real name, email, birth date, school, or location; do not claim existing chat is local-only.
- Before a child's first model send, show and require acknowledgement of: “Your message goes to AI and may be saved in this manor. Keep private details private.” Store acknowledgement locally. Require the parental gate before sending a picture. No new moderation service or runtime dependency.
- Keep prompts versioned; make the smallest useful change to existing child UI.

### Implement, in this order

1. **Gate grown-up/destructive/outbound actions and screen child-visible output.**
   Files: `components/ManorApp.tsx`, `components/FairyChatBox.tsx`, `components/MarkdownText.tsx`, `components/KnowledgeDrawer.tsx`, `components/FairyDrawer.tsx`, `app/api/agent/route.ts`, relevant focused tests; add `components/ParentalGate.tsx` and a small testable safety helper if useful.
   - Gate Profile, Customize, Fairy settings, Workflow/LangGraph, theme/lighting configuration, Reset, chat grown-up controls, external links, image sending, and Knowledge's grown-up prompt/profile controls. Leave child notes/tasks available. Keep Reset's normal confirmation after the gate.
   - Allow only `http:`/`https:` links. In child mode, do not navigate until the gate passes; failed answers get gentle feedback.
   - Screen all child-visible model text before returning it: final responses, HITL title/reason/requirements/options, step summaries, and task/note suggestions or updates. On unsafe output, use `CHILD_MODE_SAFE_REPLY` and omit related suggestions/HITL. Suppress raw token events in child mode unless validated before forwarding. Keep non-child behavior unchanged. Treat screening as defense in depth, not complete moderation.
   - Add mocked tests for dangerous/sexual/self-harm and private-contact text, including HITL/suggestion paths and no unsafe token exposure.

2. **Make a 360×800 child launcher.**
   Files: `components/ManorApp.tsx`, `components/FairyChatBox.tsx`, `components/FairyDrawer.tsx`, `app/globals.css`.
   - Show top-left Home/Back and top-right Sound + Parent controls. Home/Back closes the active chat/overlay or returns to the manor view.
   - Put a clear “Ask Pip” action in the bottom thumb zone; show 3–5 large icon-led, one-tap choices (keep Homework, Fun Fact, Story, Riddle). Make room selection usable without 3D gestures; hide adult controls from the child surface.
   - Use `min-height: 100dvh`, safe-area padding, at least 16px edge spacing, and no horizontal page overflow. Keep the tour short, dismissible, action-focused; each instruction under 10 words.
   - Store child preferences/progress and a preset animal avatar locally; don't add identity fields.

3. **Apply child-mode visual and touch rules.**
   Files: `app/globals.css`, `app/layout.tsx`, child-facing sections of `components/ManorApp.tsx` and `components/FairyChatBox.tsx`.
   - Use Nunito, Fredoka, or Quicksand (reuse the existing font source; no package). Child body/labels ≥18px; headings ≥24px; primary targets ≥60×60px; secondary ≥52×52px; ≥16px between tappable controls.
   - Use simple 1–2 word labels with clear icons, visible `:active` feedback, AA contrast, and reduced-motion support. No hover-only interactions. Keep compact adult editors behind the gate; don't resize all graph controls.

4. **Add persistent, tap-triggered sound.**
   Files: `components/ManorApp.tsx`, `components/FairyChatBox.tsx`.
   - Add a top-right Sound/Mute control, persist locally, and pass state to chat. Mute cancels speech and disables read buttons until re-enabled. Never autoplay. Gracefully handle unsupported speech and late voice loading; add no audio assets/dependencies.

5. **Make starter choices teach.**
   Files: `components/FairyChatBox.tsx`, new `lib/prompts/child-mode.v2.ts` (consult but do not edit `child-mode.v1.ts`), active callers `lib/prompts/supervisor.v2.ts` and `lib/prompts/synthesizer.v2.ts`, `docs/prompts.md`, prompt tests.
   - Present the four existing intents as large visual one-tap cards. Replace child-visible jargon (“orchestrate,” “Supervisor intake,” “workflow step”) with plain words.
   - Wire v2 into active prompts. Export `PROMPT_ID`, `PROMPT_VERSION`, and `CHANGELOG`; define measurable bounds/schema and model settings per `AGENTS.md` (including two few-shot examples for structured prompts). For homework, ask what the learner tried or give one small hint before an answer; explain in short steps and check understanding. Answer ordinary questions simply without forcing a quiz. Preserve warm safety/privacy redirects, output bounds/schemas, and untrusted-data boundaries.

6. **Prevent rapid duplicate actions; test mobile.**
   Files: `components/ManorApp.tsx`, `components/FairyChatBox.tsx`, `tests/ui-invariants.test.ts`, `tests/e2e/smoke.spec.ts`, relevant prompt/API tests; edit `playwright.config.ts` only if needed.
   - Use a ref-based 300ms lock at submit/run boundaries; React state disabling alone is insufficient.
   - Add mocked tests and a 360×800 Playwright path verifying child entry/header/3–5 choices, no horizontal overflow, target sizes/gaps, gate protection for settings/reset/links, and one request after rapid repeated submit taps.
   - Keep desktop render-budget tests intact. Do not alter 3D builders; report mobile 3D budget as a separate follow-up if unverified.

### Done means

- At 360×800, “Ask Pip” and ≤5 primary choices are obvious; safe-area layout has no horizontal page overflow.
- Settings, reset, and external navigation require solving the gate. Child typography, touch sizes/gaps, contrast, press feedback, reduced motion, and sound behavior meet the rules above.
- A first-send sharing notice and picture grown-up confirmation appear; local child preferences/progress/avatar add no identity fields; existing database/API persistence is unchanged.
- Active child prompt teaches with hints. Unsafe final, interrupt, suggestion, and token output is withheld/replaced in child mode; mocked tests prove it.
- Rapid duplicate submit/run taps are locked; mobile Playwright coverage passes.

### Verify and hand off

Follow `AGENTS.md` verification matrix. Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` where defined/applicable. Report each exact command/result; mark anything not run `NOT RUN` with the reason. Use the required `AGENTS.md` handoff format, briefly listing changes, files, and verification. Do not claim unrun tests or live-model behavior.

### Out of scope

Full local-only database/chat migration, auth/account redesign, external moderation, new dependencies, new 3D art/geometry, adult workflow/HITL schema changes, unrelated refactors, and mobile 3D optimization.

## PROMPT END
