---
title: "Child-Friendly UX Follow-Up Review — Storybook Manor"
repository: "simplayz/fairly-brain-manor"
branch: "arena/3e2d5c6a-fairly-brain-manor"
base_commit: "3dca817c75ab7c8017e2af3bc9bf887c7fc83575"
reviewed_at_utc: "2026-12-17"
method: "Read-only static source review"
status: "Static review snapshot; follow-up implemented and verified 2026-12-17"
---

# Child-Friendly UX Follow-Up Review — Storybook Manor

## Executive summary

The current branch already contains substantial child-facing work: Pip's greeting, four learning-oriented starter prompts, a first-run tour, Web Speech read-aloud buttons, a versioned child-mode prompt, a lightweight output guard, a Big Text option, a 44px tap-target class, idle nudges, celebrations, and drawing/photo input. This review does **not** repeat those shipped features as missing.

The remaining high-value gaps are compliance and completion gaps against the requested children's UI/UX specification: there is no real parental gate; child safety checks only a narrow part of the generated output; child data is still persisted through the manor API/database and sent to the configured model without a child-facing notice; the main shell is a dense desktop-style 3D workspace rather than a 360×800 child launcher; and the implemented text/touch/audio controls do not yet meet the specified sizes and placement.

The associated, copy-ready implementation brief is [`child-friendly-next-steps-implementation-prompt.md`](./child-friendly-next-steps-implementation-prompt.md).

## Prioritized findings

### P0 — Put grown-up, destructive, and outbound actions behind an adult challenge

**Evidence / files**
- `components/ManorApp.tsx:1221–1285` mounts Profile, Customize, Fairy, and Workflow drawers directly.
- `components/ManorApp.tsx:1567–1692` exposes Profile, Customize, Fairy, LangGraph, theme/lighting controls, and Reset in the main dock. Reset is guarded only by an inline confirmation row.
- `components/FairyChatBox.tsx:292–314` uses a one-tap “Grown-ups” toggle; it is not an adult challenge.
- `components/MarkdownText.tsx:49–59` opens rendered links in a new tab.
- No `<ParentalGate />` component exists.

**Recommendation**
Add a reusable `components/ParentalGate.tsx` using a randomized two-digit addition challenge. Require it before settings panels (including theme/lighting configuration), reset, and external-link navigation. Keep child notes/tasks available, but gate grown-up-only prompt/profile controls. Replace the chat's direct advanced toggle with a route through the gate; make the unlock temporary and close it when the parent panel closes.

**Why it matters**
A child can currently reach controls that can alter profile/settings, open advanced workflow tools, navigate away, or reset saved work without proving an adult is present. A second confirmation click is not a parental gate.

### P0 — Make child safety and data handling cover the complete interaction

**Evidence / files**
- `app/api/agent/route.ts:65–78` checks only a small set of unsafe phrases.
- `app/api/agent/route.ts:293–315` sends graph interrupt payloads before the final-response guard at `361–373`; the guard checks `donePayload.finalResponse`, not every visible suggestion or HITL field. Raw token events are also emitted before the final guard, even though the current client ignores them.
- `components/ManorApp.tsx:670–730` sends the user's goal, room/workflow data, and optional image to `/api/agent`.
- Manor state/chat is persisted through `app/api/manor/route.ts` and `lib/db/index.ts` using SQLite/libSQL. The child flow has no clear notice about persistence or model sharing.
- `components/FairyDrawer.tsx:168–191` permits free-text avatar identity/persona fields.

**Recommendation**
Centralize child-output screening before anything is returned to the child. Cover final text, HITL titles/reasons/options, step summaries, task/note suggestions, and updates; do not expose unvalidated token text in child mode. When content is blocked, show a safe, kind fallback and discard associated suggestions. Add tests for these paths. Before the first model send, clearly disclose in child-readable language that the message goes to AI and may be saved; require the parental gate before sending a picture. Avoid requesting identity details, and store child-specific preferences/activity progress locally with preset animal avatars. Do not silently migrate the existing manor database; a full local-only conversion is a separate architecture decision and should be surfaced honestly.

**Why it matters**
The current regex is a backstop, not a complete child-safety policy, and it misses some user-visible output paths. The app also has no local-first child profile/progress boundary or notice that chat and images may leave the device.

### P1 — Replace the dense workspace entry point with a mobile-first child launcher

**Evidence / files**
- `components/ManorApp.tsx:1125–1194` renders a full-screen manor and a top-left title/statistics card, not Home/Back navigation.
- `components/ManorApp.tsx:1368–1695` renders a horizontally scrollable dock with many controls.
- `components/FairyChatBox.tsx:243–251` uses a fixed popup layout; chat entry depends on finding the 3D fairy or the dock.
- `app/globals.css:14–21` and the root `h-screen` class do not explicitly use `100dvh` or safe-area insets.

**Recommendation**
Create a 360×800-first child surface with a clear one-tap “Ask Pip” action and three to five large visual activity/room choices. Keep the 3D manor as an optional way to explore, not the only way to start. Use the top-left area for Home/Back and top-right for Sound and Parent Gate; keep child actions in the bottom thumb zone. Convert the existing static tour into a short guided tap-through, and use `100dvh` plus safe-area padding.

**Why it matters**
The current first screen asks a child to interpret a 3D workspace and scan a long, horizontally scrolling control dock. The key learning action is not persistently obvious on a small phone.

### P1 — Meet child typography, target-size, spacing, and press-feedback requirements

**Evidence / files**
- `app/globals.css:43–67` scales 10–13px utility text only to 12–15px and defines `.tap-target` as 44px.
- `components/FairyChatBox.tsx`, `components/ManorApp.tsx`, and the drawers contain many 10–13px labels, unmarked controls, and 4–8px gaps.
- `app/layout.tsx:29–36` loads Fraunces and Plus Jakarta Sans rather than a specified rounded child-legible family.

**Recommendation**
Create child-mode design tokens/classes for 18px minimum body/labels, 24px+ headings, 60px primary targets, 52px secondary controls, and 16px spacing. Apply them to the child launcher, chat, tour, and child actions; keep adult-only editors compact behind the gate. Use Nunito, Fredoka, or Quicksand, add visible `:active` feedback, and preserve reduced-motion behavior.

**Why it matters**
The existing “Big Text” and 44px target feature is a useful start but remains below the requested pre-reader and small-hand thresholds. Small text and close controls make mis-taps and missed instructions likely.

### P1 — Make Pip a tutor, not only a friendly answer generator

**Evidence / files**
- `components/FairyChatBox.tsx:63–68` already has four good starter ideas, but they are text chips rather than large illustrated choices.
- `components/FairyChatBox.tsx:231–235, 340–345, 947–951` still contains adult terms such as “Orchestrating room agents,” “Supervisor intake,” and “orchestrate.”
- `lib/prompts/child-mode.v1.ts:29–36` already requests simple language and short steps, but does not establish a hint-first tutoring loop.

**Recommendation**
Keep the four existing learning intents, present them as icon-led one-tap cards with short labels, and replace remaining child-visible jargon. Add a new versioned child prompt (do not edit v1 in place) that asks what the learner has tried, gives one helpful hint before a homework answer, explains in small steps, and checks understanding. Keep prompts/instructions short and preserve existing output schemas and untrusted-data delimiters.

**Why it matters**
Starter prompts already trigger engagement; the next gain is making the assistant reliably build understanding rather than simply producing an answer to copy.

### P2 — Add a persistent, top-right sound preference

**Evidence / files**
- `components/FairyChatBox.tsx:179–210, 397–413` provides a per-message read/stop button.
- `components/ManorApp.tsx:1168–1194` has no global Sound/Mute control.

**Recommendation**
Add an app-level Sound/Mute toggle, persist the preference locally, pass it into chat, and cancel speech when muted. Keep speech explicit tap-to-read (never autoplay); handle unavailable Web Speech and late-loaded voices gracefully.

**Why it matters**
Per-message TTS helps, but pre-readers and families need one persistent, predictable control for spoken output.

### P2 — Enforce single-tap behavior and test the actual mobile experience

**Evidence / files**
- `components/FairyChatBox.tsx:220–229, 975–987` and `components/ManorApp.tsx:695–731` rely on `isRunning` state; there is no explicit 300ms submit lock at the action boundary.
- `playwright.config.ts:68–84` configures Desktop Chrome; current `tests/ui-invariants.test.ts` does not assert child viewport sizing or touch targets.
- `components/ManorViewport.tsx:395–456` reduces DPR/shadow size on coarse-pointer devices; `tests/render-budgets.test.ts:78–113` asserts the desktop scene budget only.

**Recommendation**
Use a ref-based 300ms lock for navigation and submission, and add Playwright checks at 360×800 for layout, no horizontal page overflow, target dimensions/spacing, parent-gate behavior, external links, and double-submit prevention. Track the separate mobile 3D geometry budget rather than silently treating the desktop-only test as mobile proof.

**Why it matters**
Children may tap repeatedly when feedback is delayed. Desktop-only tests cannot establish that the child path is legible, reachable, and safe on the requested viewport.

## Recommended implementation sequence

1. Gate adult/destructive/external actions and close the child-safety output paths.
2. Add the mobile child launcher and required header controls.
3. Apply child-mode type, spacing, target, and pressed-state tokens.
4. Add the global sound preference and improve tutoring triggers/behavior.
5. Add 360×800 Playwright coverage and handler-level tap locks.
6. Keep full local-only migration as an explicitly tracked architecture decision; the mobile 3D geometry and point-light budget follow-up is now implemented and verified separately.

## Review boundary

The findings above are a read-only static snapshot from before implementation. The follow-up brief was then implemented on `arena/3e2d5c6a-fairly-brain-manor`; the current verification and remaining limitations are recorded below.

## Implementation follow-up — 2026-12-17

Implemented the child launcher and parent gate, child-safe output/link handling, first-send and image-sharing notices, local child preferences/avatar, child-facing visual/touch/audio behavior, guided activity and tutoring prompts, and explicit anti-duplicate run locking. The active supervisor and synthesizer wrappers are version 3 and compose the new child-mode v2 layer; v2 wrappers remain historical. Mobile-render follow-ups add coarse-pointer/software-WebGL geometry LOD, triangle trimming, static batching, tiered point-light budgets, and a software-specific built-in fairy LOD without changing the manor database/API contract. The desktop-fairy follow-up compacts only low-priority ornamental body-voxel accents, uses box geometry for feather cells, and keeps normal, curious-with-badge, and happy expressions at ≤12,000 triangles while retaining core voxels and key face/wing details. The default mobile node-side scene measures 39,498 triangles / 77 calls; the 360×800 software-WebGL browser profile measures 35,074 triangles / 52 calls, including a 1,820-triangle fairy. The desktop node-side scene measures 226,470 triangles / 179 calls, and a desktop-tier Playwright profile checks the browser renderer's recurring ≤250,000-triangle / ≤180-call budget plus the ≤12k fairy cap. Desktop static shadows are refreshed on manor/item and floor-visibility changes, then cached between edits; the animated fairy does not cast stale shadows. The E2E budget is measured after the first shadow-map build, while the map is cached for subsequent frames. Software WebGL is capped at 60,000 triangles / 80 calls, mobile at 80,000 / 80, and desktop at 250,000 / 180. Point-light budgets are 4 desktop / 2 mobile / 0 software WebGL; built-in fairy caps are ≤12k desktop / ≤5k mobile / ≤2k software.

### Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS — 46 files, 285 tests |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS — 30 tests, including the 360×800 live renderer-budget profile and desktop-tier built-in-fairy profile checks |
| `git diff --check` | PASS |
| Live model evaluation | **NOT RUN** — `OPENCODE_API_KEY` is unavailable in this environment. No live-model behavior is claimed. |

The E2E server runs the generated standalone build (including copied static assets). A follow-up fixed a cooldown window that could drop a chat send and raised the profile drawer above the bottom controls so its submit action remains clickable. The 360×800 browser test asserts the software/mobile triangle, draw-call, DPR, shadow, point-light, and fairy LOD budgets. The captured software-WebGL profile is **35,074 triangles / 52 calls**, including a **1,820-triangle** built-in fairy (DPR 1, no shadows, no point lights); node-side mobile measurements report **39,498 triangles / 77 calls**. A separate Playwright test uses a test-only renderer-identity override to exercise desktop tier selection under SwiftShader, then checks the recurring browser-rendered desktop scene (≤250k triangles / ≤180 calls), four-light profile, and ≤12k built-in fairy; this is profile-selection coverage, not a physical desktop-GPU benchmark. The desktop node-side scene measures **226,470 triangles / 179 calls**. Desktop shadows render once at startup and are cached until manor/item or floor-visibility changes; the desktop budget assertion runs after this initial shadow-map build. Mobile/software behavior is unchanged. Render-budget tests still print non-failing Three.js warnings about undefined `map`, `emissive`, and `bumpMap` material parameters. The live-model evaluation remains `NOT RUN` because `OPENCODE_API_KEY` is unavailable.
