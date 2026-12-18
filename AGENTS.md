---
title: "AGENTS.md — Multi-Provider AI Coding Assistant Guide"
repository: "simplayz/fairly-brain-manor"
spec: "AGENTS.md (vendor-neutral, single source of truth)"
version: "0.1.5"
last_verified_commit: "e1caafe3e3ee0561e1f3807fcf1976d1881a9e70"
updated_utc: "2026-12-18"
---

# AGENTS.md — Storybook Manor (`simplayz/fairly-brain-manor`)

This file is the **single, vendor-neutral operating contract** for any AI coding assistant, autonomous agent, or human-plus-agent workflow making feature additions, changes, or bug fixes in this repository.

> **Cross-tool discovery:** Keep all agent rules here in `AGENTS.md`. If a specific IDE or CLI assistant expects a different instruction filename, create a symlink or a one-line pointer referencing `AGENTS.md` instead of duplicating these rules.

---

## 1. Fast Project Orientation

**Storybook Manor** is a Next.js 15 / React 19 / TypeScript 5.9 spatial second-brain application featuring:
- A procedural multi-floor 3D diorama built directly with Three.js (`^0.187.0`).
- A customizable voxel fairy avatar with binary `.glb` export/upload.
- Per-room knowledge vaults (markdown notes, resources, prioritized tasks, editable sub-agent prompts).
- An interactive LangGraph `StateGraph` builder with TypeScript, Python, and JSON code export.
- Local SQLite or remote libSQL/Turso persistence via Drizzle ORM (`^1.0.0-rc.6`) and `@libsql/client`.
- A server-side AI orchestration endpoint (`POST /api/agent`) using LangGraph and `@langchain/openai` with OpenCode Go.
- A child-friendly mode (P1–P10): kid-simplified prompts + greeting, browser read-aloud (Web Speech API, no new dependency), first-run tour, advanced-controls opt-out, safety output guard, "Big Text"/44px tap targets, ambient idle fairy nudges, and multimodal drawing/photo input (P9, gated by `MULTIMODAL_MODEL`). Production child prompts live in versioned `lib/prompts/child-mode.v2.ts` and `lib/prompts/child-vision.v1.ts`. R-03 also adds scoped Pip sessions with server-derived default-room/graph/tool scope; this is not a live-safety certification.

### Primary Reference Documents
- **Architecture, features & Mermaid diagrams:** [`README.md`](./README.md)
- **Prioritized technical audit (`F-01`–`F-16`), budgets & roadmap:** [`docs/review/20261215-2310-repository-review-v0.1.0.md`](./docs/review/20261215-2310-repository-review-v0.1.0.md)
- **Child-safe foundation status and phase gates:** [CR-001](./docs/change-requests/CR-001-child-safe-truthful-foundation.md) and [ADR-0001](./docs/adr/0001-child-safe-truthful-learning.md)
- **Hosted migration/live-provider/retention/safety plan:** [CR-001 hosted verification](./docs/change-requests/CR-001-hosted-verification-plan.md) — proposed and **NOT RUN** until owner inputs and separate action approval exist

### Current Prototype Reality (Read Before Editing)
Do not assume a capability is wired end-to-end just because it appears in the UI or types:
1. **LangGraph runtime is active:** `/api/agent` uses an OpenCode-backed StateGraph with SSE and persisted interrupt/resume. Subagent nodes execute through DeepAgents (`createDeepAgent`) with a room-scoped read-only backend, strict tool allowlists and tool budgets; the outer router, review and synthesizer nodes remain plain graph nodes. The read-only VFS adapter and selected room-scoped VFS tools remain available separately.
2. **Tools have different scopes:** configured node tools execute against SQLite. VFS tools scope reads to the node's room, but legacy knowledge tools and supervisor context have broader access. Review `README.md` before changing permissions.
3. **Profile and HITL:** profile proposals require explicit approval; model reads and proposals require separately configured tools and per-message consent. Pending workflow interrupts are checkpointed and resumable; the UI does not grant new profile permissions on resume.
4. **Authentication is mandatory and role-scoped:** `MANOR_API_TOKEN` is required. Adult routes accept a shared bearer token or an eight-hour signed adult cookie; scoped child routes require a seven-day signed child capability cookie. Cookies are `HttpOnly; Secure; SameSite=Strict; Path=/`; there is no anonymous local opt-out or per-user account/age verification. The parental token is not a complete safety boundary. See the README for privacy, lazy-cleanup, and retention caveats.
5. **Custom `.glb` bytes:** validated uploads persist in browser IndexedDB; the filename is stored in SQLite. Browser storage is separate from database backups.
6. **Whole-state saves:** `ManorApp` sends debounced transactional snapshots with revision checks and retains full chat history. Legacy clients omitting revisions can bypass conflict protection; failed unsaved changes can be lost on reload.
7. **Limits are scoped:** the API has per-stream graph/node budgets and subagent tool-call limits, not global concurrency or lifetime thread budgets. Model-provider calls remain unverified without a configured key.
8. **Guided planning and chat diagrams are review-gated:** planning and reflection only prepare editable drafts (explicit send; no scheduler or auto check-ins); SVG/Mermaid/xyflow diagrams are validated and then rendered inert or sanitized; xyflow edits apply only through a diff-reviewed single-fence rewrite under the revision-checked autosave; task/note create and update suggestions require explicit review and apply once via idempotent receipts.

### Repository Ownership Map
Read only the files needed for your task; avoid pulling the entire 2,757-line `manor-builder.ts` into context unless editing manor architecture.

| Domain | Authoritative Files | Notes |
| --- | --- | --- |
| Domain contracts | `lib/types.ts` | Core interfaces shared by client, API, DB, and exporter |
| Session & child scope | `lib/adapters/session-auth.ts`, `lib/application/child-scope-contract.ts`, `lib/application/workflow/child-scope.ts` | Signed role sessions, mandatory adult guards, fixed default-only child room/tool/graph scope |
| Seed data & catalog | `lib/default-data.ts` | 16-item `ITEM_CATALOG`, `DEFAULT_ROOMS`, `OBSERVATORY_ROOM`, 25 `DEFAULT_ITEMS`, `DEFAULT_FAIRY`, `DEFAULT_WORKFLOW`, color swatches |
| Themes & UI tokens | `lib/themes.ts` | 5 presets (`rosewater`, `matcha`, `autumn`, `twilight`, `mistfjord`) |
| Persistence schema | `lib/db/schema.ts` | 12 Drizzle SQLite tables, including additive `child_threads` metadata |
| Persistence runtime | `lib/db/index.ts` | libSQL singleton, raw SQL DDL mirror, seed, versioned migrations and guarded legacy upgrades, transactional read/write |
| Manor API | `app/api/manor/route.ts` | `GET`, `PUT`, `POST { action: 'reset' }` |
| Agent API | `app/api/agent/route.ts` | `POST` LangGraph/OpenCode streaming workflow (`intake`, `workflow`, `chat`, `hitl_reply`) |
| LangGraph exporter | `lib/langgraph-export.ts` | `exportStateGraphToJSON`, `exportStateGraphToTypeScript`, `exportStateGraphToPython`, `triggerTextDownload` |
| Root UI state & dock | `components/ManorApp.tsx` | Hydration, auto-save, drawer state, agent runner, `H` hotkey, bottom dock |
| 3D viewport lifecycle | `components/ManorViewport.tsx` | `WebGLRenderer`, `OrbitControls`, `RoomEnvironment`, raycaster, keyboard movement, animation loop, software-WebGL pacing |
| 3D manor geometry | `lib/three/manor-builder.ts` | **2,757 LOC** — hillside, roofs, rooms, windows, atmosphere, item placement, `dispose()` |
| 3D furniture props | `lib/three/furniture.ts` | 16 procedural furniture builders (`buildFurnitureItem`) |
| 3D fairy avatar & GLB | `lib/three/fairy-avatar.ts` | `buildVoxelFairyRig`, `exportFairyToGlb`, `loadCustomFairyGlb` |
| 3D geometry primitives | `lib/three/geometry-helpers.ts` | `seededRand`, `fbm2`, `roundedBox`, shingles, bell-cast roofs, rocks, leaves, flowers, arches, balusters, ivy |
| 3D procedural textures | `lib/three/textures.ts` | 10 seeded `CanvasTexture` generators + `getFloorTexture` |
| Feature drawers | `components/KnowledgeDrawer.tsx`, `components/CustomizeDrawer.tsx`, `components/FairyDrawer.tsx`, `components/WorkflowDrawer.tsx`, `components/FairyChatBox.tsx` | Side panels & supervisor chat popup |
| Markdown rendering | `components/MarkdownText.tsx` | Lightweight inline renderer (bold, inline code, headings, lists) |
| App shell & CSS | `app/layout.tsx`, `app/page.tsx`, `app/globals.css` | Tailwind v4 `@import "tailwindcss"`, `@theme inline`, Google Fonts |
| Unused template files | `hooks/use-mobile.ts`, `lib/utils.ts`, `public/assets/aistudio/*` | Do not extend or rely on without checking current references |

---

## 2. Environment, Commands & Verification Matrix

### Package Manager & Runtime
- Node.js 20+ and `npm ci --legacy-peer-deps` are verified. `bun.lock` is checked in but Bun installs have not been verified with the npm security override; see README.
- **Do not** run `npm run clean` / `bun run clean`: the script deletes local build artifacts that may be valuable.
- Run lint separately as well as the production build so results are explicit.

### Core Commands
```bash
# Install dependencies (only when missing or lockfile changed)
npm ci --legacy-peer-deps   # reproducible npm install

# Development server
npm run dev

# Static typecheck
npm run typecheck           # or: npx tsc --noEmit

# Lint
npm run lint

# Tests (vitest: schemas, HTTP guards, DB round-trip, API contracts)
npm test                    # or: npx vitest run

# Production build (also runs Next.js type validation)
npm run build
```

### Environment Variables (`.env.local`)
- `OPENCODE_API_KEY` — required for live `/api/agent` and `/api/planning` model calls.
- `MULTIMODAL_MODEL` — optional vision-capable model used by the child-friendly drawing/photo input (P9). When unset, shared images use a gentle text fallback and are never sent to the model.
- `DATABASE_URL` — defaults to `file:./data/manor.db` (or remote libSQL/Turso URL).
- `LIBSQL_AUTH_TOKEN` — optional token for remote libSQL/Turso.
- `APP_URL` — optional additional trusted origin for HTTP guards; see `.env.example`.
- `MANOR_API_TOKEN` — required server-only parent/bearer credential and session-signing key-derivation input. There is no `ALLOW_LOCAL_NO_AUTH` bypass; rotating the token invalidates signed sessions.
- `MANOR_CHECKPOINT_DB` — persistent adult/child HITL checkpoint store, defaulting to `file:data/langgraph.db`. It may be separate from `DATABASE_URL`; deletion is not cross-database transactional, and child cleanup is request-driven rather than a background-erasure guarantee.
- When introducing configurable models, read `process.env.OPENCODE_MODEL` and document it in `.env.example`.

### Required Checks by Change Type
Every agent must execute all applicable checks before finishing. If a check cannot run (for example, `node_modules` is absent or no `OPENCODE_API_KEY` is configured), report it as **`NOT RUN`** with the exact reason — **never** fabricate passing output or invent a passing claim.

| Change Type | `tsc --noEmit` | `lint` | `build` | Targeted Check |
| --- | :---: | :---: | :---: | --- |
| Docs / Markdown only | Skip | Skip | Skip | Verify relative links, code-fence parity, and Mermaid block structure |
| UI / React / CSS | Required | Required | Required | Check light + `Twilight` dark theme, no console errors |
| `lib/types.ts` / `lib/default-data.ts` | Required | Required | Required | Verify all consumers & DB serialization compile |
| `lib/db/*` / `app/api/manor/*` | Required | Required | Required | Round-trip save + reload + reset against a temp SQLite file |
| `app/api/agent/*` / Prompts | Required | Required | Required | Verify `400` on invalid payload, schema compliance, HITL gating |
| `lib/langgraph-export.ts` | Required | Required | Required | Verify emitted TS parses and emitted Python passes `python3 -m py_compile` (including edge cases: leading digits, collisions, newlines, `"""`) |
| `lib/three/*` / `ManorViewport.tsx` | Required | Required | Required | Verify WebGL renders with zero errors, `dispose()` cleans new GPU objects, and `renderer.info.render` stays within Section 3.4 budgets |
| Tests | Required | Required | Optional | `npm test` — report exact pass/fail counts (Playwright lands with F-14) |

---

## 3. Hard Non-Negotiable Invariants

Follow every `MUST` / `MUST NOT` rule below strictly. Prefer explicit, testable constraints over implicit conventions.

### 3.1 Data Integrity & Persistence
- **MUST** keep `lib/types.ts`, `lib/db/schema.ts`, `lib/db/index.ts` (raw SQL DDL, read, write), `app/api/manor/route.ts`, and `lib/default-data.ts` synchronized whenever adding, renaming, or removing a persisted field.
- **MUST NOT** trigger auto-save `PUT /api/manor` unless initial `GET /api/manor` succeeded with `2xx` (never overwrite SQLite with `DEFAULT_MANOR_STATE` after an offline load failure).
- **MUST NOT** silently omit persisted fields during sanitization (for example, preserve `themeId`, `hitl`, `isIntake`).
- **MUST** generate new entity IDs (notes, resources, tasks, items, rooms, nodes, edges, chat messages, HITL records) with `crypto.randomUUID()` rather than `Date.now()` or `array.length + 1`.
- **MUST** preserve user data when toggling optional spaces (use `room.hidden` for Sky Observatory instead of filtering it out of `rooms`).
- **MUST** clear any cached initialization promise (`globalForDb.manorDbInitPromise`) on rejection so transient DB failures do not poison the process.
- **MUST** preserve `file::memory:` URLs untouched (do not pass `:memory:` through `path.resolve`).
- **MUST** increment `ManorState.version` and write an idempotent, non-destructive migration whenever altering persisted schema defaults; **MUST NOT** default missing `version` in `PUT` to `1` if that re-triggers destructive upgrades.

### 3.2 Security & API Contracts
- **MUST NOT** import or expose `OPENCODE_API_KEY` or `LIBSQL_AUTH_TOKEN` in any `'use client'` module, `NEXT_PUBLIC_*` variable, or API response.
- **MUST NOT** commit `.env*` (except `.env.example`), local SQLite files (`data/*.db`), or generated `tsconfig.tsbuildinfo`.
- **MUST** validate incoming API request bodies with a runtime schema (e.g., `zod`) and enforce explicit payload size bounds; return `400` for malformed JSON or invalid payloads, never `500`.
- **MUST NOT** return raw `err.message` or stack traces in `500` HTTP responses; log structured diagnostics server-side and return a generic client-safe message.
- **MUST NOT** interpolate untrusted strings unescaped into LLM instructions, generated TypeScript `//` comments, generated Python `#` comments, or Python `"""..."""` docstrings.
- **MUST NOT** use `dangerouslySetInnerHTML`, `eval`, or `new Function`. If turning resource `urlOrRef` values into clickable `<a href>` links, permit only `http:` and `https:` protocols with `rel="noopener noreferrer"`.

### 3.3 React, UI & Accessibility
- **MUST** keep `'use client'` directives at the top of browser-only components and never import Three.js (`three`) or `window`/`document` inside Server Components or API routes.
- **MUST NOT** invoke another React state setter inside a `setState((prev) => ...)` updater callback.
- **MUST** check `res.ok` (and content-type where appropriate) before calling `res.json()` on `fetch` responses.
- **MUST** keep overlay UI compatible with both light themes and `Twilight` dark theme, maintaining **WCAG AA contrast (`>= 4.5:1`)** for body text and button labels.
- **MUST NOT** place `select-none` on containers holding readable/copyable text (notes, chat messages, exported code); restrict `select-none` to interactive canvas/drag handles.
- **MUST** guard global keyboard shortcuts against `input`, `textarea`, `select`, `isContentEditable`, and modifier keys (`ctrlKey`, `metaKey`, `altKey`).
- **MUST NOT** add `backdrop-filter` blur overlays directly over the WebGL canvas (preserves compositor frame rate).
- **MUST** maintain `ManorViewport` cleanup safety under React 19 `StrictMode` (double mount/unmount in dev) and handle `webglcontextlost` / unavailable WebGL gracefully without crashing the tree.
- **MUST** follow Tailwind CSS v4 conventions in `app/globals.css` (`@import "tailwindcss"`, `@theme inline`); do not introduce a Tailwind v3 `tailwind.config.js`.
- **MUST** keep child-friendly accessibility affordances intact when editing `components/ManorApp.tsx` or `components/FairyChatBox.tsx`: primary touch actions carry the `.tap-target` minimum 44px hit area (P8), the "Big Text" dock toggle drives the `.text-comfortable` root class, the ambient idle fairy nudge (P10) is kid-only, CSS-only, dismissible, and fires at most once per ~3 min (and never during an agent run or celebration), and the praise micro-toast shares the `celebrating` window (P7). Do not gate these behind advanced-control opt-out.

### 3.4 Three.js, Shader & Asset Pipeline Budgets (Mandatory)
Every 3D feature or asset change **MUST** stay within these runtime budgets:

| Metric | Desktop (`dpr <= 2`) | Mobile (`dpr <= 1.5`) | Software WebGL |
| --- | --- | --- | --- |
| Target frame rate | 60 FPS | 30–60 FPS | Paced (`afterDraw`) |
| Total rendered triangles | `<= 250,000` | `<= 80,000` | `<= 60,000` |
| Draw calls (`render.calls`) | `<= 180` | `<= 80` | `<= 80` |
| Hero avatar (fairy) `LOD0`–`LOD3` | `<= 12k / 5k / 2k / 600` | Start at `LOD1` (`<= 5k`) | Start at `LOD2` (`<= 2k`) |
| Furniture prop (per item) | `<= 2,500` tris, `<= 4` draw calls | `<= 1,200` tris, `<= 3` draw calls | `<= 1,200` tris |
| Key directional shadow map | `2048x2048` `PCFSoftShadowMap` | `1024x1024` `PCFSoftShadowMap` | Disabled |
| Dynamic `PointLight` count | Fixed pool `<= 4` (no recompile) | Fixed pool `<= 2` | `0` |
| Transparent / additive particles | `<= 64`, `depthWrite: false`, no shadow | `<= 24` | `<= 12` |
| Procedural canvas textures | `256x256`–`512x512` (seamless) | `256x256` (aniso `<= 4`) | `128x128`–`256x256` (aniso `1`) |
| Custom uploaded `.glb` | `<= 10 MB`, `<= 50k` tris, `<= 2048px` tex | `<= 10 MB`, warn `> 20k` tris | `<= 10 MB` |

Additional 3D implementation rules:
- **MUST NOT** trigger a full `buildStorybookManor` teardown for incremental property edits (item position/rotation/scale, `lampIntensity`, color swaps); patch existing handles in place.
- **MUST** dispose every newly allocated `BufferGeometry`, `Material`, `Texture`, `InstancedMesh` (calling `inst.dispose()`), `RoomEnvironment`, and `WebGLSync` (including when unmounting while unsignaled). Never dispose geometries flagged `userData.sharedGeo === true` unless tearing down the module cache.
- **MUST** reuse/instance repeated geometry (`InstancedMesh`) and share cached materials instead of instantiating per-item `MeshPhysicalMaterial` for matte surfaces.
- **MUST** set `depthWrite = false` and `castShadow = false` on transparent smoke, haze, and particle meshes, and avoid `THREE.DoubleSide` on closed extruded solids.
- **MUST** make every animation lerp/damping frame-rate independent (`1 - Math.exp(-k * dt)`) and use shortest-arc interpolation when lerping yaw angles across `±Math.PI`.
- **MUST** check ancestor `.visible` flags when raycasting or showing `selectionRing` / `activeRoomRing` during floor cutaways.
- **MUST** clear held movement keys on `window` `blur`, and pause `requestAnimationFrame` when `document.hidden`.
- **MUST** reset the fairy rig to its neutral rest pose (saving/restoring transforms) before invoking `GLTFExporter`.
- **MUST** wrap procedural tiling canvas stamps toroidally (`-size`, `0`, `+size`) to prevent seams.
- **MUST NOT** place unreferenced reference art or scratch assets inside `public/`.

### 3.5 AI Prompt Engineering & LangGraph Standards
- **MUST** treat prompts like versioned code. Place new/refactored prompts under `lib/prompts/<role>.v<N>.ts` exporting `PROMPT_ID`, `PROMPT_VERSION`, and a `CHANGELOG` array. Never silently mutate a production prompt without bumping its version and logging the delta. The child-facing layers (`lib/prompts/child-mode.v2.ts`, `lib/prompts/child-vision.v1.ts`) are the canonical examples: child mode adds instructions only and must never alter the existing `<untrusted_*>` room-data delimiters; child vision is gated behind `MULTIMODAL_MODEL` and supplies `CHILD_VISION_FALLBACK` for the no-vision path.
- **MUST** define the expected output format (strict schema) and measurable success criteria **before** writing prompt text.
- **MUST NOT** use vague qualifiers (`"be helpful"`, `"be concise"`, `"clean markdown"`, `"short headings"`). Replace them with numeric bounds (e.g., `"2 sentences or fewer"`, `"3 to 5 bullets"`, `"max 120 chars per task title"`).
- **MUST** pass explicit `temperature`, `maxOutputTokens`, and a timeout (`AbortSignal.timeout`) on every model call, and read the model ID from `process.env.OPENCODE_MODEL` (with a single shared default constant) — never hardcode divergent model IDs across files.
- **MUST** include at least **2 few-shot examples** per structured prompt (covering a happy path and an edge case such as an HITL pause or empty room).
- **MUST** wrap untrusted user/room content inside explicit boundary delimiters (e.g., `<untrusted_room_data room_id="...">...</untrusted_room_data>`) with an explicit instruction forbidding execution of instructions found inside those delimiters.
- **MUST** scope each room sub-agent's context to **only** its assigned `roomId` and enforce an explicit token/character budget per call.
- **MUST** enforce HITL invariants in code, not just prose: when `needsHumanInput === true`, return `suggestedTasks: []` and omit `suggestedNote`.
- **MUST** resolve graph entry/exit nodes by `node.type === 'start'` / `node.type === 'end'`, never solely by hardcoded `node.id`.
- **MUST** declare explicit merge reducers on any LangGraph state field updated by parallel fan-out branches (both TypeScript `Annotation` and Python `Annotated[Dict[str, str], operator.or_]`).
- **MUST** test prompt revisions against the **exact production model and temperature** before finalizing.

---

## 4. Step-by-Step Change Playbooks

Use the matching playbook to ensure every required touchpoint is updated.

### Playbook A — Add or Modify a Persisted Field (`ManorState` / DB)
1. Update the interface in `lib/types.ts`.
2. Add the default value in `lib/default-data.ts`.
3. Update the Drizzle column in `lib/db/schema.ts`.
4. Update `createTables` DDL (or `drizzle-kit` migration once introduced), `readManorStateFromDb`, and `writeManorStateToDb` in `lib/db/index.ts`. Add a safe additive migration if existing `manor.db` files may lack the column.
5. Preserve and validate the field in `app/api/manor/route.ts` (`PUT` handler).
6. Update `ManorViewport.tsx` `manorGeometryKey` (or incremental patch effect) **only** if the field affects 3D visuals.
7. Wire the field into the relevant UI drawer/component.

### Playbook B — Add a New Furniture Catalog Item
1. Add the union member to `ItemCatalogType` in `lib/types.ts`.
2. Add the catalog entry to `ITEM_CATALOG` in `lib/default-data.ts` (category: `Knowledge`, `Furniture`, `Lighting`, or `Decor`).
3. Implement its `case` in `buildFurnitureItem` (`lib/three/furniture.ts`), pivoted flush at bottom-center (`y = 0`), respecting the `<= 2,500` tris / `<= 4` draw calls budget. Mark any module-shared geometry `userData.sharedGeo = true`.
4. Verify click selection, color customization (`primaryColor`, `accentColor`), duplication, and deletion in `CustomizeDrawer.tsx` and `ManorViewport.tsx`.

### Playbook C — Add a New Room or Theme Preset
- **New Theme:** Add a `ManorThemeId` union member and preset in `lib/themes.ts` (`scene`, `exterior`, `roomHarmony` for all default room IDs, and `ui` with WCAG AA contrast verified for every text/surface pair, including HITL buttons). Verify `ManorViewport.tsx` and all drawers respect it.
- **New Room:** Add the room to `DEFAULT_ROOMS` (or optional constant) in `lib/default-data.ts`, add its `roomHarmony` entry to all 5 themes in `lib/themes.ts`, add camera framing in `getPresetPose` (`components/ManorViewport.tsx`) and `CameraPreset` (`lib/types.ts`) if fixed, add geometry support in `lib/three/manor-builder.ts` (avoiding unbounded `PointLight` additions), and handle existing DB migration in `lib/db/index.ts`.

### Playbook D — Add or Modify a LangGraph Node Type
1. Update `GraphNodeType` in `lib/types.ts`.
2. Add palette styling in `NODE_COLORS` and the `<select>` option in `components/WorkflowDrawer.tsx` (keep `start` and `end` immutable/disabled).
3. Update runtime execution in `app/api/agent/route.ts` (or the compiled LangGraph graph factory once migrated).
4. Update **both** `exportStateGraphToTypeScript` and `exportStateGraphToPython` (and JSON schema if versioned) in `lib/langgraph-export.ts`.
5. Update `DEFAULT_WORKFLOW` in `lib/default-data.ts` only if the default template should include it.

### Playbook E — Add or Edit an AI Prompt
1. Create a new versioned file under `lib/prompts/` (e.g., `router.v2.ts`) rather than overwriting without a changelog entry.
2. Specify `PROMPT_ID`, `PROMPT_VERSION`, `CHANGELOG`, target model env var, `temperature`, `maxOutputTokens`, and `zod` output schema.
3. Add `>= 2` few-shot examples and numeric length/count constraints.
4. Delimit all untrusted inputs and validate post-conditions in TypeScript.
5. Update callers (`app/api/agent/route.ts` and `lib/langgraph-export.ts` if shared) and run contract/eval tests against the target model and temperature.

### Playbook F — Modify the Voxel Fairy or GLB Pipeline
1. Update `FairyCustomization` / style unions in `lib/types.ts` and defaults/swatches in `lib/default-data.ts`.
2. Update `buildVoxelFairyRig` and/or `loadCustomFairyGlb` in `lib/three/fairy-avatar.ts` (cull interior voxels, share cached geometries, keep `LOD0–LOD3` in mind, dispose all resources including GLTF textures, guard `box.isEmpty()`).
3. Add controls in `components/FairyDrawer.tsx` (distinguish error text styling from success text styling).
4. Update `fairyKey` in `components/ManorViewport.tsx` **only** if a rig rebuild is genuinely needed; prefer live updates inside `fairy.update(...)`.
5. Verify `.glb` export captures rest pose and `.glb` upload rejects invalid/oversized files cleanly.

### Playbook G — Modify 3D Lighting, Shaders, or Procedural Textures
1. Share `seededRand` from a single helper (do not duplicate it).
2. Keep `CanvasTexture` generators in `lib/three/textures.ts` deterministic, seamless (toroidal wrap), and correctly tagged (`SRGBColorSpace` for color maps, `NoColorSpace` for bump/roughness/normal maps), and dispose every texture in `textures.dispose()`.
3. Keep `LIGHTING_CONFIGS` in `components/ManorViewport.tsx` and `scene` objects in `lib/themes.ts` aligned.
4. Test under `daylight`, `sunset`, and `twilight`, plus software-WebGL fallback (`isSoftwareGl`).

### Playbook H — Fix a Finding from the Review Doc
1. Read the matching `F-XX` entry in [`docs/review/20261215-2310-repository-review-v0.1.0.md`](./docs/review/20261215-2310-repository-review-v0.1.0.md).
2. Check its listed files, line references (re-verify against current lines before editing), and acceptance criteria.
3. Implement the smallest clean fix satisfying all acceptance criteria — do not bundle unrelated findings unless strictly coupled (e.g., adding `zod` for `F-04` and reusing it in `F-11`).
4. Report the finding ID (`F-XX`) in your handoff summary and note any follow-up finding left open.

---

## 5. Known Repo Traps (Avoid Regressing or Repeating)

Historical issues recorded at commit `9744e14` (full details in the review doc). This is not a current open-issue list: many later phases fixed entries below. Line numbers and statuses are historical; re-verify against current code before editing.
- **FIXED (F-03)** `app/api/manor/route.ts:30-43` — `sanitized` omitted `themeId`, resetting it to `'rosewater'` on every save.
- **FIXED (F-02)** `components/ManorApp.tsx:124` — `setDbLoaded(true)` in `finally` armed auto-save even after a failed `GET /api/manor`.
- **FIXED (F-10)** `components/ManorApp.tsx:282` — `setSelectedItemId` was called inside a `setState` updater.
- **FIXED (F-10)** `components/ManorApp.tsx:295-308` — `handleToggleFloor3` removed `observatory` instead of toggling `hidden`.
- **FIXED (F-10)** `components/ManorApp.tsx:491-536` — `handleResolveHitl` omitted `skipUserBubble: true`.
- `components/ManorApp.tsx:624` — root `select-none` blocks text selection inside drawers (`F-13`).
- `app/api/agent/route.ts:353` — returns `suggestedTasks`/`suggestedNote` even when `needsHumanInput === true` (`F-06`).
- `lib/langgraph-export.ts:96, 104` — TS fallback returns `'next'` while the branch map key is `'branch_1'` when unlabeled; Python `room_findings` lacks a merge reducer (`F-05`).
- `lib/three/manor-builder.ts:281` — checks `opts.edgeScallopGeo` but passes `opts.tileGeo` into `InstancedMesh` (`F-12`).
- `components/ManorViewport.tsx:216, 709, 738` — rebuilds manor & fairy twice on mount and rebuilds the entire manor on every slider tick (`F-07`).
- `components/ManorViewport.tsx:580` — linear yaw `lerp` spins across `±Math.PI` (`F-12`).
- `components/WorkflowDrawer.tsx:597-628` — `START`/`END` nodes can have their type overwritten via `<select>` (`F-11`).
- `components/FairyChatBox.tsx:206` — `chatHistory.length <= 1` hides `STARTER_PROMPTS` once the intake message is appended (`F-13`).
- `components/FairyChatBox.tsx:474-475` — `#ffffff` text on `#e6c27a` in `Twilight` fails WCAG AA contrast (`F-13`).
- **FIXED (F-15)** `lib/default-data.ts` & `components/FairyChatBox.tsx` — stale `"Garden Turret"` references replaced with `"VFS Vault"` (the `lib/db/index.ts` migration still matches the old name on purpose; architectural "turret" geometry labels are not room copy).
- `.eslintrc.json` & `eslint.config.mjs` — both legacy and flat ESLint configs exist; `eslint-config-next` (`16.0.8`) mismatches `next` (`^15.4.9`) (`F-16`).
- `.gitignore` — `tsconfig.tsbuildinfo` is tracked and `data/` is not ignored (`F-16`).

---

## 6. Multi-Provider Agent Execution & Handoff Protocol

This repository may be edited sequentially or in parallel by **different AI coding assistants across multiple providers** (plus human reviewers). Follow this protocol so any agent can pick up another agent's work deterministically.

### 6.1 Standard 4-Phase Workflow
1. **Inspect & Scope:** Read the task brief, check `git status --short`, and open only the target files from Section 1's ownership map. Confirm exact line contents before editing.
2. **Plan (required when touching `>= 3` files, schemas, APIs, prompts, or 3D builders):** List exact files to create/modify, the contract changes, and the verification commands before making edits.
3. **Minimal, Focused Edit:** Implement one coherent change. Do **not** reformat untouched code (especially `lib/three/manor-builder.ts`), rename unrelated symbols, or revert unrelated local changes present in the working tree.
4. **Verify & Report:** Run every applicable command from Section 2's matrix and emit the exact handoff report in Section 6.4.

### 6.2 Git & Repository Safety
- **Do not** create branches, switch branches, rename branches, commit, push, merge, close, or open PRs unless explicitly instructed by the user.
- **Do not** run destructive git commands (`git reset --hard`, `git checkout -- .`, `git clean -fd`, `git push --force`).
- **Do not** edit `bun.lock` or `package.json` unless adding/removing a dependency is required by the task; prefer zero new dependencies when existing libraries suffice.

### 6.3 Escalate vs. Proceed Autonomously
- **Proceed autonomously:** Bug fixes with clear root cause, scoped UI/a11y fixes, adding validation/disposal/tests, documentation updates, and implementing explicit task briefs.
- **Pause and ask before coding:**
  - Changing the authentication/authorization model or introducing external SaaS services.
  - Breaking persisted SQLite schema changes that cannot preserve existing user data.
  - Adding heavy or non-MIT/Apache runtime dependencies (e.g., replacing the 3D engine or ORM).
  - Altering core visual art direction, default room coordinates, or removing user-facing features.
  - Choosing between two materially different architectures (e.g., IndexedDB vs. server blob storage for `.glb` persistence) when unspecified.

### 6.4 Mandatory Agent Handoff Report Format
End every completed coding turn with these exact sections (omit nothing; write `None` or `NOT RUN (<reason>)` where applicable):

```markdown
## Handoff Summary
- **Task / Finding ID:** <e.g., F-03 or short title>
- **Outcome:** <1–2 sentences stating what changed and what did not>
- **Branch / Base:** <current branch> @ <short SHA>

## Files Changed
- `path/to/file.ts` — <concise reason, 1 line>

## Invariants & Budgets Checked
- Persistence / schema sync: <OK | N/A | Note>
- Security / validation / escaping: <OK | N/A | Note>
- UI / theme contrast / a11y: <OK | N/A | Note>
- 3D disposal / LOD / draw-call budget: <OK | N/A | Note>
- Prompt version / schema / HITL gating: <OK | N/A | Note>

## Verification
- `<command>` — `PASS` | `FAIL` | `NOT RUN (<reason>)`

## Open Risks & Next Handoff Step
- <Concrete next step, remaining finding ID, or `None`>
```

### 6.5 Reusable Task Brief Template (for Humans or Orchestrators)
Copy and fill this block when delegating work to any coding agent:

```markdown
### Task Brief
- **ID / Reference:** <e.g., F-03 / FEAT-01>
- **Type:** <feature | fix | refactor | perf | prompt | test | docs>
- **Goal:** <1–2 sentences describing the exact observable outcome>
- **In Scope:** <explicit files, modules, or routes>
- **Out of Scope:** <explicit things NOT to change>
- **Acceptance Criteria:**
  1. <Measurable, testable assertion>
  2. <Measurable, testable assertion>
- **Constraints:** Follow `AGENTS.md`. <Any extra constraint, e.g., no new deps>
- **Required Verification:** <Exact commands or manual checks expected>
- **Git Action:** <leave uncommitted | commit on current branch | open PR>
```

---

## 7. Quick Backlog Index

The following is the historical review roadmap, not a current open-issue queue. Check present code and current requirements before choosing work (see full details in [`docs/review/20261215-2310-repository-review-v0.1.0.md`](./docs/review/20261215-2310-repository-review-v0.1.0.md)):

| Phase | IDs | Priority | Focus |
| :---: | --- | :---: | --- |
| **1** | `F-02`, `F-03`, `F-04`, `F-10` | P0 / P1 | **COMPLETE (`dd93f6a`)** — offline DB wipe stopped, `themeId`/`hitl`/`isIntake` persisted, APIs locked & validated, Floor 3/GLB/ID/HITL bugs fixed (52 tests green) |
| **2 (historical)** | `F-01`, `F-05`, `F-06` | P0 / P1 | Real LangGraph.js `StateGraph` + checkpointer + SSE, fix TS/Python exporter & injection, versioned prompts + `OPENCODE_MODEL` |
| **3 (historical)** | `F-07`, `F-08`, `F-09`, `F-11`, `F-12`, `F-13` | P1 / P2 | Incremental 3D updates & leak fixes, 3D budgets/LODs, SQLite WAL & granular routes, WorkflowDrawer/3D/UX/a11y fixes |
| **4 (historical)** | `F-14`, `F-15`, `F-16` | P2 / P3 | Unit/DB/prompt-eval/Playwright test pyramid, remaining docs/copy cleanup, `package.json`/ESLint/`.gitignore`/CI |

---

## 8. Changelog

| Version | Date (UTC) | Summary |
| --- | --- | --- |
| `0.1.5` | `2026-12-18` | Link CR-001/ADR-0001 and the proposed hosted-verification plan; document persistent checkpoint storage, non-transactional cross-database deletion, explicit-auth supersession, and final adult supervisor/review resume coverage. Hosted/live checks remain NOT RUN and owner acceptance remains pending. |
| `0.1.4` | `2026-12-18` | Reconcile the operating contract with R-03: mandatory role-scoped sessions, fixed default-only Pip scope, additive child-thread metadata, production `child-mode.v2`, and explicit retention/live-safety caveats. ADR/owner acceptance and later phases remain pending. |
| `0.1.3` | `2026-12-17` | Document child-friendly mode (P1–P10): kid prompts + greeting, read-aloud, first-run tour, advanced-controls opt-out, safety guard, Big Text/44px tap targets, ambient idle nudges, and multimodal drawing/photo input (`MULTIMODAL_MODEL`-gated with text fallback). Adds `child-mode.v1.ts`/`child-vision.v1.ts` to the prompt-module registry and the new env var. |
| `0.1.2` | `2026-12-16` | Refresh runtime, persistence, profile, tool-scope and verification caveats; historical audit remains a snapshot. |
| `0.1.1` | `2026-12-15` | Post-Phase-1 refresh: `typecheck`/`test` scripts documented, test row activated in verification matrix, prototype caveats 3–4 updated (partial HITL persistence, guarded APIs), five Phase 1 traps marked FIXED (`dd93f6a`), backlog Phase 1 marked complete. |
| `0.1.0` | `2026-12-15` | Initial vendor-neutral `AGENTS.md` covering repository orientation, prototype caveats, verification matrix, domain invariants, 3D/prompt budgets, 8 change playbooks, known traps, multi-provider handoff contract, task brief template, and backlog index. |
