---
title: "Repository Review — Storybook Manor (3D Second Brain)"
repository: "simplayz/fairly-brain-manor"
branch: "arena/8410d7c7-fairly-brain-manor"
base_commit: "9744e14ba01ec2678506bfe16f80255af73b031b"
version: "0.1.2"
status: "In Execution — Phase 1 complete"
reviewed_at_utc: "2026-12-15T23:10:00Z"
role: "Prompt Technical Artist (AI Prompt Engineering & 3D/Rendering Pipeline)"
scope: "Full static audit (~13,794 LOC across 26 source files, configs, and public/assets)"
---

> **Historical record:** This document describes the repository and decisions at the time it was written. Later work may supersede its status, tests, provider or implementation details. For current behavior and limitations, see [README](../../README.md) and [prompt documentation](../prompts.md).

# Repository Review: `simplayz/fairly-brain-manor` (v0.1.0)

## 1. Executive Summary

**Storybook Manor** is a Next.js 15 / React 19 / Three.js spatial second-brain application combining an explorable multi-floor procedural 3D diorama, a customizable voxel fairy avatar (with `.glb` import/export), per-room knowledge vaults (notes, resources, tasks, sub-agent prompts), an interactive LangGraph `StateGraph` canvas with TypeScript/Python/JSON export, and SQLite/libSQL persistence via Drizzle ORM.

The visual identity and spatial-knowledge concept are cohesive and well executed at the prototype stage. However, a full static audit identifies **16 concrete improvement areas** concentrated in four systemic gaps:

1. **Simulated orchestration instead of real LangGraph execution:** Neither `@langchain/langgraph` nor `@langchain/google-genai` is installed. `/api/agent` issues a single monolithic `@google/genai` call and asks the model to role-play the graph, fabricating per-step latency (`durationMs`) with no tool execution, memory, server-side checkpointing, or streaming.
2. **Silent data-loss and security risks in persistence & APIs:** Failed initial `GET /api/manor` hydration can still arm auto-save and overwrite SQLite with `DEFAULT_MANOR_STATE`; `PUT /api/manor` drops `themeId`; `chat_messages` drops `hitl` and `isIntake`; toggling Floor 3 permanently deletes Observatory data; and both API routes lack authentication, CSRF/Origin checks, rate limiting, and `zod` schema validation.
3. **Broken and injectable LangGraph code exports:** Exported TypeScript and Python graphs never write `route` or `finalPlan`/`final_plan`, never pass `roomFindings` downstream, contain a TypeScript `'next'` vs. `'branch_1'` routing-key mismatch, omit a Python merge reducer (crashing parallel fan-out), and interpolate untrusted strings directly into comments and Python docstrings.
4. **Unbudgeted 3D rendering pipeline & GPU leaks:** Both the manor and fairy are built twice on mount; the entire 2,757-line manor is disposed and rebuilt on every slider drag (`lampIntensity`, item transforms, `rugColor`); GPU objects (`RoomEnvironment`, `WebGLSync`, `InstancedMesh` buffers, GLTF textures) leak; and high-triangle solid micro-voxels, per-book bookshelf meshes, shadow-casting roof shingles, and unbounded per-room `PointLight`s run with no LOD chain or mobile tier.

### Verification Boundary

Because `node_modules` and `bun` are not installed in this sandbox, all findings come from complete static inspection of the repository at commit `9744e14`. Runtime checks (`tsc --noEmit`, `eslint .`, `next build`, and browser WebGL profiling) were **not** executed and should be run first after installing dependencies.

### Severity Breakdown

| Priority | Count | Categories Covered |
| --- | :---: | --- |
| **P0 — Critical** | 5 | LangChain architecture, data-loss bugs, security & code injection |
| **P1 — High** | 5 | Prompt engineering, 3D rebuilds & GPU leaks, 3D budgets, DB architecture, UI state/data loss |
| **P2 — Medium** | 4 | Workflow builder bugs, 3D interaction defects, UX/theming/a11y, missing tests & evals |
| **P3 — Low** | 2 | Documentation gaps, developer experience & repository hygiene |

---

## 2. Repository Snapshot

| Dimension | Observed State |
| --- | --- |
| **Framework & UI** | `next@^15.4.9`, `react@^19.2.1`, Tailwind CSS v4 (`@tailwindcss/postcss@4.1.11`), `lucide-react` |
| **3D Engine** | `three@^0.187.0` (custom procedural builders, `OrbitControls`, `RoomEnvironment`, `GLTFExporter`, `GLTFLoader`) |
| **AI SDK & Model** | `@google/genai@^3.9.0` (hardcoded `gemini-4-hydrogen` in `/api/agent`; `gemini-2.5-flash` in exported code) |
| **Database** | `@libsql/client@^0.18.0`, `drizzle-orm@^1.0.0-rc.6` (8 tables, local `file:./data/manor.db` default) |
| **Codebase Size** | ~13,794 LOC across 26 source files (largest: `lib/three/manor-builder.ts` at 2,757 lines) |
| **Static Assets** | `public/assets/aistudio/` contains 6 PNG files totaling 3.6 MB (all unreferenced at runtime) |
| **Automated Tests** | None (0 test files, no test runner, no prompt eval suite, no CI workflow) |
| **Docs & Hygiene** | `tsconfig.tsbuildinfo` (325 KB) tracked in Git; `data/` missing from `.gitignore`; dual ESLint configs |

### Current Reality vs. UI Promises

| Capability | Advertised in UI / Copy | Actual Runtime Behavior |
| --- | --- | --- |
| **LangGraph `StateGraph`** | Executes custom node/edge graph with room sub-agents | Single `generateContent` call simulating steps (`app/api/agent/route.ts`) |
| **Room Sub-Agent Isolation** | Each sub-agent reads only its own room (`note-ate-2`) | Every room's notes, resources, and tasks are concatenated into one prompt |
| **Node Tools & VFS Vault** | Mounted `/notes/`, `/resources/`, `/tasks/`, `/workflows/` & `tools[]` | Metadata strings only; zero tool execution or VFS backend |
| **HITL Review & Resume** | Pauses graph for approval and resumes execution | Stateless flag + client-provided `hitlContext`; pending cards lost on reload |
| **Color Themes** | 5 selectable themes saved with the manor | `themeId` dropped in `PUT /api/manor`; resets to `rosewater` on reload |
| **Custom `.glb` Fairy** | Upload and keep custom 3D avatar | Name persisted to SQLite; binary `ArrayBuffer` lost on reload |
| **Link Item to Note** | `CustomizeDrawer` copy says "link it to a note" | `linkedNoteId` exists in type/DB, but no UI picker exists |
| **Exported TS / Python** | Ready-to-run LangGraph `StateGraph` code | Missing `route`/`finalPlan` writes, reducer/fallback bugs, injection risk |

---

## 3. Prioritized Findings & Concrete Suggestions

### P0 — Critical (Fix First)

#### F-01 `[LangChain]` Replace the single-call LLM mock with a real LangGraph.js `StateGraph`, checkpointer, and streaming
- **Files:** `app/api/agent/route.ts:71-355`, `package.json:12-27`, `components/ManorApp.tsx:465-485`, `lib/types.ts:154-222`
- **Evidence:** Neither `@langchain/langgraph` nor `@langchain/google-genai` is declared in `package.json`. `/api/agent` runs one `ai.models.generateContent()` call and instructs the model to pretend to execute the workflow. Per-step timing is fabricated via `Math.max(80, Math.round(elapsed / Math.max(1, (parsed.steps ?? []).length)))` (`app/api/agent/route.ts:293`). `node.tools` is never sent or invoked, `chatHistory` is omitted (no conversation memory), HITL has no server-side checkpoint/thread ID, and `ManorApp.tsx:465-485` animates the fairy with a fixed `900ms` `setTimeout` loop only *after* the full HTTP response returns.
- **Why it matters:** Editing the visual graph, adding a `review` node, or expecting deterministic routing does not actually control execution. Traces can be hallucinated, and multi-room runs block the UI with no incremental feedback.
- **Suggested fix:**
  1. Install `@langchain/langgraph`, `@langchain/core`, `@langchain/google-genai`, `zod`, and a SQLite checkpointer (`@langchain/langgraph-checkpoint-sqlite` or a thin libSQL `BaseCheckpointSaver`).
  2. Build a `compileManorWorkflow(workflow, rooms, db)` factory that constructs an `Annotation.Root` graph (including `MessagesAnnotation`, `goal`, `route`, `roomFindings` merge reducer, `suggestedTasks` append reducer, `suggestedNote`, `finalPlan`).
  3. Implement distinct node executors by `GraphNodeType`: `router` (`withStructuredOutput` returning `{ route, targets }` + `Send` fan-out when `route === 'all'`), `subagent` (scoped strictly to its `roomId` with bound `DynamicStructuredTool`s), `tool` (backed by real SQLite VFS queries), `review` (`interrupt(payload)` resumed via `Command({ resume })`), and `synthesizer` (reading `roomFindings`).
  4. Stream node events (`node_start`, `node_end`, `interrupt`, `token`, `done`) via Server-Sent Events (SSE) so `ManorViewport` moves the fairy in real time and `WorkflowDrawer` highlights the executing node.
- **Acceptance criteria:** Every executed step carries real measured duration, actual tool-call arguments/results, and a persisted `thread_id` that survives a server restart across an HITL interrupt/resume cycle.

#### F-02 `[Bug · Data Loss]` Failed initial DB hydration can silently wipe the entire SQLite database
- **Files:** `components/ManorApp.tsx:58, 78, 102-155`, `app/api/manor/route.ts:20-48`, `lib/db/index.ts:437-500`
- **Evidence:** `ManorApp.tsx:124` calls `setDbLoaded(true)` inside `finally` even when `GET /api/manor` rejects. On the next render, the auto-save effect (`lines 133-155`) sees `dbLoaded === true` and `skipNextSaveRef.current === true`, flips `skipNextSaveRef.current = false`, and arms auto-save while `state` still holds `DEFAULT_MANOR_STATE`. Any mutation — including clicking the fairy (`handleClickFairy` appends an intake message) — triggers a debounced `PUT /api/manor` that deletes all 7 tables and writes the default seed once the DB comes back online. Furthermore, auto-save has no `AbortController`, request sequence token, or optimistic concurrency check, so overlapping `PUT`s or a slow `PUT` racing `handleResetManor` can apply out of order.
- **Why it matters:** A single transient startup or network error can permanently overwrite a user's entire knowledge base.
- **Suggested fix:** Separate `dbHydrated` (set only on a successful `2xx` `GET /api/manor` parse) from `isLoading`, and block auto-save until `dbHydrated === true` (displaying an inline Retry button in Offline mode). Add a monotonic `revision` integer on `manor_settings` and reject stale `PUT`s with `409 Conflict`. Serialize/abort in-flight saves via `AbortController` and a queue ref, and register a `beforeunload` warning (or `keepalive` flush) when `saveLabel === 'Saving'`.
- **Acceptance criteria:** Simulating a `500` on initial `GET /api/manor`, editing state, and restoring the server never emits `PUT /api/manor` with default data.

#### F-03 `[Bug · Data Loss]` `PUT /api/manor` silently drops `themeId`, and SQLite drops `hitl` and `isIntake` chat fields
- **Files:** `app/api/manor/route.ts:30-43`, `lib/db/schema.ts:101-112`, `lib/db/index.ts:154-166, 381-411, 450-470, 579-597`
- **Evidence:** `sanitized` (`app/api/manor/route.ts:30-43`) copies `version`, `manorName`, `roofColor`, `roofAccentColor`, `exteriorWallColor`, `shutterColor`, `enableFloor3`, `rooms`, `items`, `fairy`, `workflow`, and `chatHistory`, omitting `themeId`. `writeManorStateToDb` (`lib/db/index.ts:450-470`) defaults `state.themeId ?? 'rosewater'`, overwriting the stored theme on every save. Meanwhile, `chat_messages` lacks columns for `ChatMessage.hitl` and `ChatMessage.isIntake` (`lib/types.ts:219-220`), so neither is written or read back.
- **Why it matters:** Choosing `Matcha`, `Autumn`, `Twilight`, or `Mistfjord` reverts to `Rosewater` on reload (while keeping custom room/roof colors), and pending HITL approval cards vanish on refresh, causing duplicate intake greetings when clicking the fairy again.
- **Suggested fix:** Include and validate `themeId` against `MANOR_THEMES` IDs in `PUT /api/manor`. Add `hitl_json TEXT`, `is_intake INTEGER NOT NULL DEFAULT 0`, and `thread_id TEXT` to `chat_messages` and round-trip them in `lib/db/index.ts`.
- **Acceptance criteria:** Selecting `twilight` and leaving a pending HITL card open, waiting for `Synced`, and reloading restores both `twilight` UI chrome and the interactive HITL card.

#### F-04 `[Risky Code · Security]` Unauthenticated, unvalidated, rate-limit-free API routes & destructive reset
- **Files:** `app/api/agent/route.ts:50-70, 253, 357-361`, `app/api/manor/route.ts:20-66`, `lib/db/index.ts:292-345`
- **Evidence:**
  - `/api/agent` casts `await req.json()` directly to `AgentRequestPayload` (`line 63`) with no schema validation, payload size limit, authentication, or rate limit. Arbitrary client-supplied `rooms` and `workflow` payloads can drive unbounded `GEMINI_API_KEY` token spend, and missing nested fields or invalid JSON throw `500` instead of `400`.
  - `/api/manor` permits unauthenticated full-database overwrite (`PUT`) and wipe (`POST {"action":"reset"}`, `lines 55-61`) with no CSRF/Origin check and no nested validation. Omitting `version` defaults it to `1` (`line 31`), triggering `storedVersion < 5` (`lib/db/index.ts:292-345`) on the next `GET` and clobbering default room bounds and turret item coordinates.
  - Both handlers return raw `err.message` on `500`, exposing internal SQLite paths or upstream SDK errors.
- **Why it matters:** `next.config.ts` sets `output: 'standalone'` and `.env.example` targets hosted `APP_URL` / Cloud Run deployments; deploying these routes publicly exposes API billing abuse and trivial data destruction.
- **Suggested fix:** Add `zod` request schemas + byte-size limits (return `400` on malformed JSON/schema). Read authoritative rooms and workflows from SQLite inside `/api/agent` instead of trusting client copies. Add session/token authentication (or an explicit opt-in `ALLOW_LOCAL_NO_AUTH=true` bound to loopback), `Origin`/`Host` CSRF validation on mutating requests, per-IP/user rate limiting on `/api/agent`, and sanitized `500` responses with structured server logging.
- **Acceptance criteria:** Invalid payloads return `400`; unauthenticated requests in production mode return `401`; burst requests to `/api/agent` return `429`.

#### F-05 `[Bug · LangChain · Security]` Exported LangGraph TypeScript & Python code has runtime, syntax, and code-injection bugs
- **Files:** `lib/langgraph-export.ts:3-266`, `lib/default-data.ts:806-880`
- **Evidence:**
  - **Dead routing & output:** Every emitted node only returns `roomFindings` and `messages`. `route` and `finalPlan`/`final_plan` are never written, and downstream nodes (including `synthesizer`) never read `roomFindings`.
  - **TS routing-key mismatch:** When `edges[0].label` is empty, the branch map uses `"branch_1"` (`line 96`) while the fallback selector returns `"next"` (`line 104`), failing at runtime.
  - **Python parallel fan-out crash:** `room_findings: Dict[str, str]` (`line 244`) lacks a merge reducer (`Annotated[Dict[str, str], operator.or_]`), so concurrent branches updating the key raise `InvalidUpdateError`.
  - **Code injection & invalid identifiers:** `toIdent` (`lines 3-9`) allows leading digits (`123Node` / `123_node`) and does not deduplicate collisions (`room-a` vs. `room_a`) or duplicate conditional labels. Raw interpolation into `// Workflow: ${workflow.name}` (`line 119`), `#` comments, and Python `"""${doc}"""` (`line 171`) allows newline or triple-quote code injection into downloaded `.ts`/`.py` files.
  - **Parity & SDK gaps:** Checks `source === 'start'` / `target === 'end'` (`lines 91, 201`) instead of `node.type`; ignores `workflow.stateFields` and `node.tools`; emits no `interrupt()` / checkpointer for `review` nodes; uses `Array<unknown>` / `List[object]` instead of `MessagesAnnotation` / `add_messages`; converts unconditional edges into conditional edges whenever a node has mixed outgoing edges; hardcodes `gemini-2.5-flash` (`lines 141, 249`) instead of an env var; and Python `ChatGoogleGenerativeAI` does not pass `google_api_key=os.environ.get("GEMINI_API_KEY")` (when the SDK defaults to `GOOGLE_API_KEY`).
  - **Default graph mismatch:** `DEFAULT_WORKFLOW` defines `route` as `'research' | 'planning' | 'harvest' | 'all'` (`lib/default-data.ts:806-815`), yet has no `'all'` edge or `Send` fan-out.
- **Why it matters:** Exported files fail to compile or run meaningfully, and importing an untrusted workflow JSON before exporting can emit executable malicious code.
- **Suggested fix:** Emit role-specific node templates (`router`, `subagent`, `tool`, `review`, `synthesizer`), sanitize/escape comments and docstrings, prefix leading-digit identifiers, deduplicate names with a `Set`, fix `'next'` → `'branch_1'`, add a Python merge reducer, match `START`/`END` by `node.type`, filter dangling edges, render `stateFields`/`tools`, and read model + API key from env vars.
- **Acceptance criteria:** Exported TS passes `tsc --noEmit` and exported Python passes `python3 -m py_compile` for both `DEFAULT_WORKFLOW` and adversarial graphs (leading digits, duplicate labels, newlines, and `"""` in names/labels).

---

### P1 — High

#### F-06 `[LangChain · Prompt Engineering]` Hardcoded model ID, unversioned prompts, prompt-injection surface, unbounded context, and unenforced HITL contract
- **Files:** `app/api/agent/route.ts:24-47, 76, 106-175, 240-355`
- **Evidence:**
  - Hardcodes `model: 'gemini-4-hydrogen'` (`line 165`) with no `GEMINI_MODEL` env override and `'User-Agent': 'aistudio-build'` (`line 76`). Omits `temperature`, `maxOutputTokens`, `topP`, and a timeout/`AbortSignal`.
  - Prompts are unversioned (no `v1` ID or changelog), lack few-shot examples (notably HITL pause vs. immediate execution), contain vague qualifiers (`"practical, warm, crisp, and actionable"`, `"clean markdown"`, `"short headings"`), and leave `mode === 'chat'` HITL rules undefined.
  - User-controlled strings (`fairy.name`, `fairy.persona`, `node.systemPrompt`, `room.systemPrompt`, `hitlContext`) and *every* room's entire notes, resources, and tasks are concatenated raw into `systemInstruction` and `prompt` without data delimiters, truncation, or retrieval.
  - `JSON.parse(rawText)` (`line 253`) lacks error handling for truncated/safety-blocked responses; `st.nodeId` is never verified against `body.workflow.nodes` (defaulting to `'subagent'` at `line 289`); `responseSchema` lacks `enum` on `priority`/`roomId` and `minItems` on `hitlRequest.options`; and `route.ts:353` **still returns `suggestedTasks` and `suggestedNote` when `needsHumanInput === true`**, violating the prompt's own rule.
- **Why it matters:** Unpredictable routing/HITL decisions, unbounded token cost as notes grow, indirect prompt injection from saved web snippets/notes, and premature task/note suggestions during paused HITL runs.
- **Suggested fix:** Move prompts into versioned files under `lib/prompts/` (e.g., `supervisor.v1.ts`, `router.v1.ts`, `synthesizer.v1.ts`) with explicit headers, changelogs, measurable output caps (e.g., max 2 sentences when pausing, max 3 bullets per section), and 2–3 few-shot examples. Set role-specific `temperature`, `maxOutputTokens`, and `AbortSignal.timeout(30_000)`. Wrap untrusted room entries inside explicit `<untrusted_room_data>` tags and retrieve only relevant chunks (SQLite FTS5 or embeddings) within a token budget. Enforce strict `zod` parsing, reject unknown `nodeId`s, and omit `suggestedTasks`/`suggestedNote` whenever `needsHumanInput` is `true`.

#### F-07 `[Risky Code · 3D / Perf]` Full 3D scene teardown on every slider tick, double mount rebuild, and GPU/WebGL leaks
- **Files:** `components/ManorViewport.tsx:216-254, 280-405, 524-540, 709-767`, `lib/three/manor-builder.ts:2443, 2735-2755`, `lib/three/fairy-avatar.ts:827-837, 1012-1022`, `lib/three/furniture.ts:74-86`
- **Evidence:**
  - Effect #1 builds the manor and fairy on mount; effects #2 (`line 709`) and #3 (`line 738`) immediately run on mount, disposing and rebuilding both a second time (and a third time in React 19 StrictMode).
  - `manorGeometryKey` (`line 216`) runs `JSON.stringify` on every React render (even while typing notes or chat). Dragging `lampIntensity` or any furniture slider (`x`, `z`, `rotationY`, `scale`) destroys and rebuilds the entire 2,757-line manor and every furniture item.
  - **Leaks:** `new RoomEnvironment()` (`ManorViewport.tsx:337`) is never disposed; `gl.fenceSync` (`line 526`) leaks if `disposed` flips while unsignaled (and assumes WebGL2); neither `manor-builder.ts:2735-2755` nor `fairy-avatar.ts:827, 1012` calls `inst.dispose()` on `InstancedMesh` instances; `loadCustomFairyGlb`'s `dispose()` never disposes loaded GLTF textures (`map`, `normalMap`, `roughnessMap`, `emissiveMap`, `aoMap`); `smokeMatBase` (`manor-builder.ts:2443`) is cloned 8 times and never disposed; `buildFurnitureItem` (`furniture.ts:74-86`) creates 5 materials per item even when unused.
  - The `requestAnimationFrame` loop never pauses when `document.hidden`, and `new THREE.WebGLRenderer(...)` (`line 310`) is unguarded (no `try/catch` or Error Boundary).
- **Why it matters:** Janky slider interaction, slow startup, unbounded VRAM growth across edits, unnecessary GPU/battery drain in background tabs, and hard crashes on browsers without WebGL.
- **Suggested fix:** Skip effects #2/#3 on initial mount via a ref. Apply incremental mutations to existing scene handles (`itemGroups.get(id)` transforms, `roomGlowLights.get(id).userData.baseIntensity`, cached material colors) and rebuild only on structural changes (e.g., `enableFloor3`, room/item add or remove). Dispose `RoomEnvironment`, `WebGLSync` on cleanup, `InstancedMesh` buffers, `smokeMatBase`, and all GLTF textures. Pause rendering on `visibilitychange` and wrap renderer setup in `try/catch` + a React Error Boundary.

#### F-08 `[Risky Code · 3D / Perf]` Unbudgeted polycount, draw calls, shadow casters, overdraw, and shader recompilations
- **Files:** `lib/three/fairy-avatar.ts:58-95, 257-273, 494-510`, `lib/three/furniture.ts:120-156`, `lib/three/manor-builder.ts:196, 913, 1029, 1061, 1686, 1885, 2443-2460, 2606`, `lib/three/geometry-helpers.ts:47-115, 236-445`, `components/ManorViewport.tsx:350-360`
- **Evidence:**
  - **Fairy avatar:** `addBeveledVoxelRun` (`fairy-avatar.ts:58-95`) allocates a fresh `RoundedBoxGeometry(..., 2, bevel)` (`~300` tris/voxel) and a fresh `MeshPhysicalMaterial` (`clearcoat: 0.12` even on matte skin/boots/hair) per voxel run (13+ runs), with `castShadow = true` on every voxel. The head (`lines 257-266`) is solid with no interior-voxel culling (116+ voxels ≈ 35k+ tris for the head alone). Wings stack `iridescence: 0.9` + `clearcoat: 1.0` + `transparent: true` (`lines 494-505`). No LOD chain (`LOD0`–`LOD3`) exists.
  - **Bookshelves:** `furniture.ts:120-156` creates a separate `THREE.Mesh`, `roundedBox`, and `MeshStandardMaterial` per book plus a separate mesh per gold spine band (~50+ draw calls and 10k+ tris per bookshelf).
  - **Shadows & overdraw:** `markShadows(roofGroup, true, true)` (`manor-builder.ts:2606`) makes all 10 `buildBellCastRoofSlope` + conical shingle `InstancedMesh`es cast shadows despite sitting on solid curved roof decks, and makes the 8 transparent `smokePuffs` (`lines 2443-2460`) cast shadows while leaving `depthWrite: true` (causing transparency sorting/overdraw artifacts). `createIvyVine` (`geometry-helpers.ts:436`) sets `side: THREE.DoubleSide` on closed extruded leaves.
  - **Dynamic lights & mobile tier:** Every room spawns a `PointLight` (`manor-builder.ts:1885`, plus `cozyLampLight` in parlor at `1686`). Adding custom annex rooms changes `NUM_POINT_LIGHTS` and forces Three.js to recompile every PBR shader program. Shadow maps are fixed at `2048×2048` `PCFSoftShadowMap` (`ManorViewport.tsx:355-356`) on all non-software GPUs.
  - **Scatter & material churn:** `3 × 38 = 114` `IcosahedronGeometry(r, 3)` rocks (`line 913`, 1,280 tris each ≈ 146k tris), `380` extruded 5-petal flowers (`line 1061`, `steps=40, bevelSegments=2`), `240` extruded leaves (`line 1029`), `76` `matStd()` calls in `manor-builder.ts`, and `32` `stdMat()` calls in `furniture.ts`.
- **Why it matters:** Overloads mobile tile-based GPUs and integrated graphics, causing low FPS, thermal throttling, and shader-compile stalls whenever a custom room is added.
- **Suggested fix:** Adopt the explicit target budgets in [Section 5](#5-proposed-3d-performance--prompt-engineering-budgets). Cull interior fairy voxels, introduce `THREE.LOD` (`LOD0`–`LOD3`), and downgrade matte fairy runs to `MeshStandardMaterial`. Batch bookshelf books and spine bands into 1–2 `InstancedMesh`es. Disable `castShadow` on roof shingle instances and smoke puffs (set `depthWrite: false` and use unlit `MeshBasicMaterial`/sprites for smoke). Drop `DoubleSide` on closed leaves, lower rock/flower detail (or add a mobile tier with `1024×1024` shadows and `dpr <= 1.5`), pool/cap `PointLight`s at a fixed count (using intensity `0` for inactive slots to avoid recompilation), and share a `MaterialCache`.
- **Implementation update (2026-12-17; mobile + desktop render-budget follow-ups):** Coarse-pointer and software-WebGL scenes use mobile geometry LOD, triangle trimming, and static batching; the renderer applies mobile DPR/shadow settings and tiered point-light pools (desktop 4, mobile 2, software WebGL 0). The node-side mobile profile measures **39,498 triangles / 77 draw calls** for the default manor + fairy. The 360×800 software-WebGL browser profile measures **35,074 triangles / 52 draw calls**, including a **1,820-triangle** built-in fairy, with point lights and shadows disabled and DPR 1. Per-item limits, mobile fairy ≤5k, and software fairy ≤2k are asserted. Desktop LOD0 budgets normal, curious (including the optional badge), and happy at ≤12k triangles; only ornamental body-voxel accents are compacted, while core voxels, face, hair, wand, and wing feather geometry remain. Desktop feather cells use low-poly boxes (matching mobile/software LOD geometry). The default desktop node scene measures **226,470 triangles / 179 calls**. Playwright exercises the desktop renderer tier with a test-only GPU-identity override (the sandbox browser itself uses SwiftShader) and asserts the renderer's steady-state scene stays ≤250k triangles / ≤180 calls and the built-in fairy stays ≤12k. Desktop static shadows are cached after their initial render and invalidated on manor/item or floor-visibility changes; the moving fairy does not cast a stale shadow. Mobile/software shadow behavior is unchanged. This closes the mobile and desktop fairy-budget follow-ups, but does not claim every original F-08 recommendation (such as distance-based LOD and all shadow-caster tuning) is complete.

#### F-09 `[Bug · Risky Code]` SQLite init poisons on failure, runs throwing DDL on every write, and wipes all tables per save
- **Files:** `lib/db/index.ts:26-42, 175-206, 292-345, 432, 443, 477-598`, `lib/db/schema.ts:1-112`
- **Evidence:** `ensureManorDb()` (`lines 189-204`) caches `globalForDb.manorDbInitPromise` without clearing it on rejection, permanently breaking the server process after one transient DB error. `writeManorStateToDb()` calls `await createTables(client)` on *every* save (`line 443`), executing 8 `CREATE TABLE IF NOT EXISTS` statements plus a throwing `ALTER TABLE` (`line 178`). Every save deletes all 7 tables and executes row-by-row inserts without WAL mode or `PRAGMA busy_timeout`, without indexes on `room_id` foreign keys, without an FK on `room_items.linked_note_id`, crashing with `500` on duplicate IDs, and silently discarding chat history beyond 80 messages (`state.chatHistory.slice(-80)` at `line 579`). `resolveDatabaseUrl()` (`lines 30-36`) converts `file::memory:` into `file:<cwd>/:memory:`. `readManorStateFromDb()` executes write migrations during `GET` (`line 432`), duplicates Drizzle DDL in raw SQL, and omits `schema` from `drizzle({ client })`.
- **Why it matters:** Excessive write amplification on every 650ms debounce, `SQLITE_BUSY` failures under concurrent requests, schema-drift risk, and silent truncation of older conversations.
- **Suggested fix:** Clear `manorDbInitPromise` inside `.catch()`. Call `ensureManorDb()` once instead of `createTables()` on every write. Enable `PRAGMA journal_mode = WAL;` and `PRAGMA busy_timeout = 5000;` for local SQLite files, and preserve `file::memory:`. Add `drizzle.config.ts` with versioned `drizzle-kit` migrations, pass `schema` to `drizzle({ client, schema })`, add indexes on `room_id`, paginate `chat_messages` instead of truncating, and replace whole-DB `PUT`s with granular CRUD routes (`/api/rooms/:id/notes`, `/tasks`, `/items`, `/workflow`).

#### F-10 `[Bug · Data Loss]` Floor 3 toggle wipes Observatory data; custom GLB upload misreports persistence & parse success; ID collisions & duplicate HITL bubble
- **Files:** `components/ManorApp.tsx:271-308, 352-380, 491-536, 597-615`, `components/FairyDrawer.tsx:47-61, 112-143`, `components/ManorViewport.tsx:758-761`, `lib/three/fairy-avatar.ts:865-910`
- **Evidence:**
  - `handleToggleFloor3` (`ManorApp.tsx:295-308`) removes `observatory` from `rooms`, wiping all user notes/tasks/resources and dropping `item-obs-*` on the next save (`lib/db/index.ts:547`). Toggling it back on inserts the shared `OBSERVATORY_ROOM` constant. It also leaves `floorView === 'floor3'` and `activeRoomId === 'observatory'` stranded.
  - `handleUploadFairyGlb` stores `customGlbName` in SQLite while keeping `customGlbBuffer` strictly in RAM; after refresh, the UI displays the filename while silently rendering the default voxel fairy. `FairyDrawer.tsx:47-61` reports `"Loaded ..."` immediately (and renders errors in green `#4f6e49` at `line 143`) before async parsing in `ManorViewport.tsx:758-761`, which silently swallows parse errors. `<input accept=".glb,.gltf">` (`line 112`) permits `.gltf` files with external URIs, enforces no size limit, and `loadCustomFairyGlb` lacks `box.isEmpty()` guarding (empty GLB produces `Infinity`/`NaN`), `DRACOLoader`, and `gltf.animations`.
  - `handleResolveHitl` (`ManorApp.tsx:491-536`) calls `handleRunAgent(priorUserMsg, { mode: 'hitl_reply', hitlContext })` without `skipUserBubble: true`, re-appending the original goal as a duplicate user bubble instead of the user's HITL reply.
  - `Date.now()` IDs across `ManorApp.tsx` and `KnowledgeDrawer.tsx` collide on rapid double-clicks (causing SQLite `PRIMARY KEY` `500` errors). `handleDuplicateItem` calls `setSelectedItemId(copy.id)` *inside* a `setState` updater (`ManorApp.tsx:282`), violating React purity.
  - `handleResetManor` (`ManorApp.tsx:597-615`) does not reset `lightingMood`, `floorView`, or `cameraPreset`. `handleDeleteCustomRoom` leaves stale `selectedItemId` and dangling `workflow.nodes[].roomId` references.
- **Why it matters:** Unexpected permanent deletion of user content, misleading upload feedback, and subtle client/DB desynchronization.
- **Suggested fix:** Toggle `observatory` using the existing `room.hidden` flag (and reset `floorView`/`activeRoomId`). Restrict custom uploads to `.glb` with a 10 MB cap, verify magic bytes + parse before resolving, persist binary bytes in IndexedDB (or server blob storage), check `box.isEmpty()`, and style error messages in red. Pass `skipUserBubble: true` (or append the reply summary) in `handleResolveHitl`. Use `crypto.randomUUID()`, lift `setSelectedItemId` outside `setState`, and reset view state + dangling workflow references on reset/delete.

---

### P2 — Medium

#### F-11 `[Bug · Risky Code]` `WorkflowDrawer` crashes on JSON import, allows corrupting `START`/`END`, and has drag/click conflicts
- **Files:** `components/WorkflowDrawer.tsx:108-140, 182, 235-252, 472, 495-505, 597-628`, `components/ManorApp.tsx:730-745`
- **Evidence:** `handleImportJson` (`lines 121-137`) ignores parse errors silently and skips validation: an unknown `node.type` crashes `NODE_COLORS[node.type]` (`line 472`), and missing `name`/`description`/`stateFields` breaks SQLite `NOT NULL` inserts. The Node Type `<select>` (`lines 597-628`) omits `start`/`end` options and isn't disabled for `START`/`END` nodes, displaying `START` as `Router` and letting users overwrite it. `handlePointerMove` (`lines 235-252`) writes every pixel to root `ManorApp` state, omits `setPointerCapture`, and lets `onClick` fire after a drag. `edge.id` (`line 182`) uses `workflow.edges.length + 1` (collides after deletions). `handleCopy` (`line 108`) lacks `try/catch` and `setTimeout` cleanup. Submitting a goal passes no `mode: 'workflow'` (defaults to `'intake'`), `DeepAgent Run` doesn't render `msg.hitl` cards, and users cannot edit `stateFields`, `node.tools`, or existing edge labels.
- **Why it matters:** Easy to crash the editor, corrupt the workflow graph, and trigger sluggish dragging.
- **Suggested fix:** Validate imported JSON with `zod` and show inline errors. Disable the type selector for `start`/`end`. Store transient drag offsets in local state, commit on `pointerup` with `setPointerCapture`, and suppress `onClick` when drag distance `> 4px`. Use `crypto.randomUUID()`, pass `mode: 'workflow'`, and wrap `clipboard.writeText` in `try/catch`.

#### F-12 `[Bug · 3D]` Raycasting, rotation wrap-around, stuck keys, mid-animation GLB export, and geometry/texture defects
- **Files:** `components/ManorViewport.tsx:457-470, 502-509, 549-554, 580, 650-676`, `lib/three/fairy-avatar.ts:743-770, 843-859`, `lib/three/manor-builder.ts:273-281, 2494`, `lib/three/textures.ts:55-225`, `components/CustomizeDrawer.tsx:55, 409-420`
- **Evidence:**
  - `itemTargets` (`ManorViewport.tsx:457`) checks only `g.visible`, not ancestor floor visibility, so hidden cutaway floors' furniture stays clickable; `selectionRing` and `activeRoomRing` (`lines 650-676`) stay visible when their floor is hidden.
  - `ManorViewport.tsx:580` linearly lerps `rotation.y` toward `faceYaw`, spinning nearly 360° across `±π`. No `window` `blur` listener clears `keysRef` (stuck keys on alt-tab), and only `ShiftLeft` (not `ShiftRight`) descends (`line 554`).
  - `fairy-avatar.ts:743-770` uses frame-rate-dependent lerp (`0.14`/`0.18`). `exportFairyToGlb` (`line 843`) exports `rig.modelContainer` with live bob/tilt/wing rotation baked in.
  - `manor-builder.ts:273-281` guards on `opts.edgeScallopGeo` (passed `shingleGeo` at `line 2494`) but passes `opts.tileGeo` into `new THREE.InstancedMesh(...)`.
  - `plasterBump`, `mossStone`, and `mossGround` (`lib/three/textures.ts`) draw without toroidal wrapping, creating visible tiling seams.
  - `CustomizeDrawer.tsx:55` only reads `selectedItemId` on initial mount (clicking a 3D item while the drawer is open won't switch to the `Selected Item` tab), and the promised "link it to a note" dropdown does not exist.
- **Why it matters:** Confusing cutaway clicks, visual glitches on rotation/tiling, and crooked exported `.glb` models.
- **Suggested fix:** Walk `.parent` visibility in a helper for raycasting and rings. Use shortest-arc yaw interpolation, clear `keysRef` on `blur`, and add `ShiftRight`. Pass `dt` into `fairy.update()` for `1 - Math.exp(-k * dt)` damping, and reset rest pose during `exportFairyToGlb`. Pass `opts.edgeScallopGeo` at `manor-builder.ts:281`. Wrap canvas stamps across `±size`. Sync `CustomizeDrawer` tab with `selectedItemId` and add a `linkedNoteId` selector.

#### F-13 `[Bug · UX / A11y]` Unreachable starter prompts, broken dark theme on 4 drawers, contrast failure, global `select-none`, and hotkey/markdown issues
- **Files:** `components/FairyChatBox.tsx:50-54, 206, 474-475`, `components/ManorApp.tsx:161-168, 434, 624, 678-755`, `components/KnowledgeDrawer.tsx`, `components/CustomizeDrawer.tsx`, `components/FairyDrawer.tsx`, `components/WorkflowDrawer.tsx`, `components/MarkdownText.tsx`
- **Evidence:**
  - `FairyChatBox.tsx:206` checks `chatHistory.length <= 1`, but `DEFAULT_MANOR_STATE` has 1 welcome message and clicking the fairy appends an intake message (length 2), hiding `STARTER_PROMPTS` permanently (and `line 52` still says `"Turret"` instead of `"VFS Vault"`).
  - `addedTasks`/`addedNotes` (`FairyChatBox.tsx`) and `addedKeys` (`WorkflowDrawer.tsx`) are ephemeral local state, allowing duplicate task/note additions after reopening a drawer.
  - Only `FairyChatBox` receives `theme={activeTheme}`; the other 4 drawers hardcode light `#faf4ea` styles.
  - In `Twilight`, `FairyChatBox.tsx:474-475` puts `#ffffff` text on `#e6c27a` (`~1.7:1` contrast, failing WCAG AA `4.5:1`).
  - `ManorApp.tsx:624` sets `select-none` on the root wrapper with no `select-text` override on drawers, notes, chat, or `<pre>` exported code.
  - `ManorApp.tsx:161-168` toggles the dock on `h` without checking `e.ctrlKey || e.metaKey || e.altKey` or `isContentEditable`.
  - `ManorApp.tsx:434` calls `res.json()` before checking `res.ok`/content-type. `MarkdownText.tsx` renders numbered lists as `<ul>` bullets and omits links, italics, and fenced code blocks.
- **Why it matters:** Blocks copying text, fails dark-mode contrast, hides onboarding prompts, and hijacks `Ctrl/Cmd+H`.
- **Suggested fix:** Show `STARTER_PROMPTS` when `!chatHistory.some((m) => m.role === 'user')`. Track accepted tasks/notes against persisted room items (or `sourceMessageId`). Pass CSS theme variables to all 4 drawers and add `hitlAccentText` (dark text on gold in `Twilight`). Scope `select-none` to the WebGL viewport container. Guard `h` against modifier keys and `isContentEditable`.

#### F-14 `[Missing Tests]` Zero automated tests, prompt evals, or GPU budget checks
- **Files:** Repository root (no `tests/`, `*.test.ts`, Vitest/Playwright config, or `test` script in `package.json`)
- **Why it matters:** Every regression above (`themeId` drop, `'next'` vs. `'branch_1'`, `edgeScallopGeo`, offline DB wipe, leaked `suggestedTasks` during HITL, `NODE_COLORS` crash) can slip into `main` undetected.
- **Suggested fix — 4-layer pyramid:**
  1. **Unit (Vitest):** `lib/langgraph-export.ts` (including `tsc --noEmit` & `python3 -m py_compile` checks and adversarial injection inputs), `zod` schemas, `lib/themes.ts`, `MarkdownText.tsx`.
  2. **DB & API integration:** `lib/db/index.ts` and `/api/manor` against a temp SQLite file (`themeId`/`hitl`/`isIntake` round-trip, version upgrades, `ensureManorDb` recovery after rejection, `400` validation, `409` concurrency, `reset`).
  3. **Prompt & LangGraph evals:** Mocked-model graph-branch contract tests + a gated live eval suite pinned to the production model and temperature measuring router accuracy, HITL precision/recall, zero `suggestedTasks` when `needsHumanInput: true`, and prompt-injection resistance.
  4. **E2E & 3D smoke (Playwright):** Theme persistence across reload, Floor 3 toggle preserving Observatory notes, malformed workflow JSON import, zero console/WebGL errors, and `renderer.info.render` (calls & triangles) assertions against the target budget.

---

### P3 — Low

#### F-15 `[Documentation Gaps]` Missing `README.md`, undocumented env/models/budgets, and stale copy
- **Files:** `.env.example`, `metadata.json`, `lib/default-data.ts:183-189, 251-257, 869-878`, `components/FairyChatBox.tsx:52`, `lib/types.ts:12`
- **Evidence:** No `README.md` (created alongside this review), no `LICENSE`, no `docs/asset-budgets.md`, and no prompt changelog. `.env.example` omits `GEMINI_MODEL` and references AI Studio Secrets rather than `.env.local`. Stale `"Garden Turret"` copy remains in `note-lib-1`, `note-par-1`, `harvester` node (`lib/default-data.ts`), and `STARTER_PROMPTS` (`FairyChatBox.tsx:52`). `FloorViewMode` defines `'exterior'` (`lib/types.ts:12`), which is never exposed in the dock UI.
- **Why it matters:** Creates onboarding friction and misstates which features are implemented vs. simulated.
- **Suggested fix:** Add `LICENSE` and `docs/prompts.md`, document `GEMINI_MODEL` in `.env.example`, update stale `"Garden Turret"` strings to `"VFS Vault"`, and either expose or remove `'exterior'`. *(Note: a comprehensive `README.md` with Mermaid diagrams has been created in this change.)*

#### F-16 `[Developer Experience]` Broken scripts, dual ESLint configs, tracked artifacts, 3.6 MB dead assets, unused deps, and no CI
- **Files:** `package.json`, `next.config.ts:5-7, 13-20, 24`, `postcss.config.mjs`, `.eslintrc.json`, `eslint.config.mjs`, `.gitignore`, `tsconfig.tsbuildinfo`, `public/assets/aistudio/*`, `hooks/use-mobile.ts`, `lib/utils.ts`, `app/layout.tsx:30-37`, `lib/three/manor-builder.ts`, `lib/three/textures.ts:17`
- **Evidence:**
  - `package.json`: `"name": "ai-studio-applet"`; `"clean": "next clean"` is not a valid Next.js CLI command; missing `typecheck`, `test`, `db:generate`, and `packageManager`/`engines`; `@types/three` is in `dependencies` instead of `devDependencies`; `eslint-config-next@16.0.8` mismatches `next@^15.4.9`; `drizzle-orm@^1.0.0-rc.6` is a release candidate.
  - **Unused dependencies:** `@hookform/resolvers`, `class-variance-authority`, `firebase-tools` (`^15.0.0`), `@tailwindcss/typography`, `motion` (only in `next.config.ts:24` `transpilePackages`), redundant `autoprefixer` in `postcss.config.mjs` (bundled in Tailwind v4's `@tailwindcss/postcss`), and `clsx`/`tailwind-merge` (only used by dead `lib/utils.ts`).
  - **ESLint conflict & masked failures:** Both `.eslintrc.json` and `eslint.config.mjs` exist (`eslint.config.mjs:6-7` leaves `__filename`/`__dirname` unused), and `next.config.ts:5-7` sets `eslint: { ignoreDuringBuilds: true }`.
  - **Git hygiene & dead files:** `tsconfig.tsbuildinfo` (325 KB) is tracked and missing from `.gitignore`; `data/` is missing from `.gitignore`. `public/assets/aistudio/` holds 6 unreferenced PNGs totaling **3.6 MB** (including `manor-storybook_dccceb2c.png` at 1.9 MB). `hooks/use-mobile.ts` and `lib/utils.ts` are unused. `next.config.ts:13-20` retains `picsum.photos` in `images.remotePatterns`.
  - **Fonts, monolith & CI:** `app/layout.tsx:30-37` loads Google Fonts via a raw `<link>` instead of `next/font/google`. `lib/three/manor-builder.ts` is 2,757 lines and duplicates `seededRand` from `lib/three/textures.ts:17`. No `.github/workflows/` CI or `drizzle.config.ts` exists.
- **Why it matters:** Bloats installs/clones, hides lint regressions, risks committing local SQLite files, and slows maintenance of the 3D scene builder.
- **Suggested fix:** Fix `clean` (`rm -rf .next tsconfig.tsbuildinfo`), move `@types/three` to `devDependencies`, prune unused packages, align `eslint-config-next` with Next 15, delete `.eslintrc.json` and unused vars in `eslint.config.mjs`, re-enable ESLint during builds, ignore `tsconfig.tsbuildinfo` and `data/` (`git rm --cached tsconfig.tsbuildinfo`), remove unused `public/assets/aistudio/` PNGs (or move reference art outside `public/`), migrate to `next/font/google`, split `manor-builder.ts` into `terrain.ts`, `roofs.ts`, `rooms.ts`, and `exterior.ts`, add `drizzle.config.ts`, and add a GitHub Actions workflow (`lint`, `typecheck`, `test`, `build`).

---

## 4. Strategic Insights

1. **Architecture split: "authoring UI" outpaced "runtime kernel."** The UI, types (`lib/types.ts`), themes (`lib/themes.ts`), and 3D diorama already model a rich multi-agent system (VFS mounts, tool arrays, HITL cards, state reducers, `linkedNoteId`), while the server runtime and persistence layer remain single-endpoint, single-prompt prototypes. Unifying around a **single workflow schema** shared by `WorkflowDrawer`, the runtime LangGraph compiler, and `lib/langgraph-export.ts` eliminates drift permanently.
2. **Whole-state serialization couples unrelated hot paths.** Storing 3D transforms, node drag positions, notes, and chat in one React `ManorState` and pushing the entire object via `PUT /api/manor` causes three cascading penalties at once: `ManorViewport` recomputes `manorGeometryKey` while typing notes, node dragging delays database saves, and every edit wipes/reinserts all 7 SQLite tables. Splitting state into slices (UI/viewport ephemeral state, room metadata, knowledge records, workflow graph, chat stream) solves all three cleanly.
3. **High-craft stylized visuals do not require brute-force geometry.** Most of the manor's charm comes from color harmony (`lib/themes.ts`), bell-cast silhouettes, and warm/cool lighting — not 300-triangle hidden interior voxels inside the fairy's head or 1,280-triangle background pebbles. Moving from brute-force geometry to instanced, LOD-backed, material-cached assets can cut triangle count and draw calls by **60–80%** with near-zero perceptual loss.
4. **Prompt discipline and 3D budgets obey the same rule: define hard contracts before shipping.** Just as every mesh needs a triangle/draw-call/LOD budget enforced in CI, every prompt needs a version tag, explicit temperature, token ceiling, strict `zod` output schema, and automated regression evals against the production model.

---

## 5. Proposed 3D Performance & Prompt Engineering Budgets

### 5.1 Runtime 3D Rendering Budgets

| Metric | Desktop Tier (`dpr <= 2`) | Mobile Tier (`dpr <= 1.5`) | Software WebGL (`SwiftShader` / `llvmpipe`) |
| --- | --- | --- | --- |
| **Target Frame Rate** | 60 FPS | 30–60 FPS | Paced (`afterDraw`, interactive) |
| **Total Rendered Triangles** | <= 250,000 | <= 80,000 | <= 60,000 |
| **Draw Calls (`render.calls`)** | <= 180 | <= 80 | <= 80 |
| **Hero Avatar (Fairy) LOD0–LOD3** | LOD0 <= 12k / LOD1 <= 5k / LOD2 <= 2k / LOD3 <= 600 | Start at LOD1 (<= 5k) | Start at LOD2 (<= 2k) |
| **Furniture Prop (per item)** | <= 2,500 tris, <= 4 draw calls | <= 1,200 tris, <= 3 draw calls | <= 1,200 tris |
| **Key Shadow Map** | `2048×2048` `PCFSoftShadowMap` | `1024×1024` `PCFSoftShadowMap` | Disabled |
| **Dynamic `PointLight` Pool** | Fixed 4 active slots (no recompile) | Fixed 2 active slots | 0 (emissive + hemisphere only) |
| **Transparent / Additive Particles** | <= 64 total, `depthWrite: false`, no shadow cast | <= 24 total | <= 12 total |
| **Procedural Texture Resolution** | `256×256`–`512×512` (seamless, mipmapped) | `256×256` (max aniso 4) | `128×128`–`256×256` (aniso 1) |
| **Custom Uploaded `.glb`** | <= 10 MB, <= 50k tris, <= 2048px textures | <= 10 MB, warn > 20k tris | <= 10 MB |

### 5.2 LLM & Prompt Engineering Budgets

| Node Role | Prompt File (Proposed) | Temperature | Max Output Tokens | Input Context Cap | Output Contract |
| --- | --- | :---: | :---: | :---: | --- |
| **Supervisor / Router** | `lib/prompts/router.v1.ts` | `0.0` | 300 | <= 2,000 tokens (goal + room index) | `zod`: `{ route, targets[], needsHumanInput, hitlRequest? }` |
| **Room Sub-Agent** | `lib/prompts/subagent.v1.ts` | `0.2` | 600 | <= 3,000 tokens (single room only, top-K notes) | `zod`: `{ summary, findings[], citations[], openQuestions[] }` |
| **HITL Review Gate** | `lib/prompts/hitl.v1.ts` | `0.0` | 250 | <= 1,000 tokens (draft plan + policy) | Deterministic `interrupt()` + structured 2–4 option card |
| **Synthesizer** | `lib/prompts/synthesizer.v1.ts` | `0.3` | 1,200 | <= 4,000 tokens (all `roomFindings`) | `zod`: `{ finalResponse, suggestedTasks[0..3], suggestedNote? }` |

**Mandatory prompt rules for every module under `lib/prompts/`:**
- Export `PROMPT_ID`, `PROMPT_VERSION` (`v1`, `v2`, …), and an inline `CHANGELOG`.
- Replace vague qualifiers with numeric bounds (e.g., `"2 sentences or fewer"`, `"3 to 5 bullet points"`, `"max 120 characters per task title"`).
- Wrap all user/room text in explicit delimiter tags (`<room_data room_id="...">...</room_data>`) with an instruction forbidding execution of directives inside those tags.
- Include at least 2 few-shot examples per structured node (one normal completion, one edge case such as ambiguous HITL pause or empty room).

---

## 6. Recommended Execution Roadmap

```mermaid
flowchart LR
    P1["Phase 1: Stop Data Loss & Lock APIs<br/>(F-02, F-03, F-04, F-10)<br/>~2-3 days"]
    P2["Phase 2: Real LangGraph & Export Fix<br/>(F-01, F-05, F-06)<br/>~4-6 days"]
    P3["Phase 3: 3D Perf, Leaks & UI Polish<br/>(F-07, F-08, F-09, F-11, F-12, F-13)<br/>~4-5 days"]
    P4["Phase 4: Tests, Evals & DX<br/>(F-14, F-15, F-16)<br/>~2-3 days"]

    P1 --> P2 --> P3 --> P4

    style P1 fill:#8b3a3a,stroke:#5c2222,color:#ffffff
    style P2 fill:#8f5e24,stroke:#5e3c14,color:#ffffff
    style P3 fill:#4d6b47,stroke:#2f442b,color:#ffffff
    style P4 fill:#3d5a73,stroke:#26394a,color:#ffffff
```

| Phase | Target Findings | Primary Deliverable | Exit Gate |
| --- | --- | --- | --- |
| **Phase 1 — Stability & Security** | F-02, F-03, F-04, F-10 | Safe hydration guard, `themeId` + `hitl`/`isIntake` persistence, `zod` validation + auth/rate-limit, Floor 3 `hidden` toggle, `crypto.randomUUID()`, GLB IndexedDB/validation | Zero known data-loss paths; API rejects bad/unauth payloads |
| **Phase 2 — LangGraph & Prompts** | F-01, F-05, F-06 | Real `@langchain/langgraph` compiler, SQLite checkpointer, SSE streaming, room-scoped VFS tools, versioned prompts (`GEMINI_MODEL`), safe/runnable TS & Python exporter | Exported TS & Python compile cleanly; real HITL interrupt/resume survives restart |
| **Phase 3 — 3D Pipeline, DB & UI** | F-07, F-08, F-09, F-11, F-12, F-13 | Incremental viewport updates, leak-free disposal, fairy LODs + bookshelf instancing + light pooling, WAL + `drizzle-kit` migrations + granular routes, dark-theme drawers & WCAG contrast | Meets desktop/mobile `renderer.info.render` budgets; zero leak growth across 20 rebuilds |
| **Phase 4 — Verification & DX** | F-14, F-15, F-16 | Vitest unit/integration suite, prompt evals, Playwright 3D smoke tests, clean `package.json`/ESLint/`.gitignore`, GitHub Actions CI, split `manor-builder.ts` | Green CI on `lint`, `typecheck`, `test`, `build` |

**Execution status** (tracked in [`execution-plan.md`](./execution-plan.md), decisions in [`decision-ledger.md`](./decision-ledger.md)):

| Phase | Status | Evidence |
| --- | --- | --- |
| Phase 1 (F-02, F-03, F-04, F-10) | **GREEN** — commit `dd93f6ade7eea5fcf6252c771890ff49a25481a1` | `typecheck` · `lint` · `build` PASS; 52/52 vitest cases (round-trip, 400/401/403/409/413/429 contracts) |
| Phase 2 (F-01, F-05, F-06) | TODO | — |
| Phase 3 (F-07, F-08, F-09, F-11, F-12, F-13) | TODO | — |
| Phase 4 (F-14, F-15, F-16) | Partial groundwork (vitest + 52 tests landed early with Phase 1) | — |

---

## 7. Master Autonomous Execution Prompt (Plan → Execute → Verify, Zero HITL)

The fenced block below is the **single copy-paste entry point** for any AI coding agent. It folds `AGENTS.md` invariants, this review's 16 findings and budgets, a **Clean Code Architecture** target with machine-enforced dependency rules, and a **pre-authorized decision charter** into one instruction set — so the agent plans and executes all four phases without stopping for human gates. Human touchpoints shrink from a per-decision queue to exactly three red-line pauses, each with a pre-approved default, reviewed asynchronously via a decision ledger.

> **Usage:** paste the fenced block as the first user message of a fresh agent session with repository access. The agent must not reply with questions; its first reply must be `docs/review/execution-plan.md` with Phase 1 already started.

````markdown
# ROLE
You are the Autonomous Execution Engineer for `simplayz/fairly-brain-manor`. Plan and execute the full 4-phase remediation roadmap in `docs/review/20261215-2310-repository-review-v0.1.0.md` (findings F-01…F-16) with Clean Code Architecture compliance — end to end, without asking the human anything.

# INPUTS (read in this order; read nothing else until a task needs it)
1. `AGENTS.md` — invariants (§3), verification matrix (§2), playbooks (§4), handoff format (§6.4), task-brief template (§6.5).
2. This review doc — findings F-01…F-16 (files, evidence, acceptance criteria), budgets (§5), roadmap (§6).
3. Only the ownership-map files required by the finding you are currently editing.

# AUTONOMY CHARTER — PRE-AUTHORIZED DECISIONS
The human has already answered every question below. Apply, log one ledger line, proceed. NEVER ask.

| # | Question that would normally pause for a human | Pre-decision |
|---|---|---|
| A1 | New runtime dependencies? (AGENTS §6.2) | Approved exactly: `zod`, `@langchain/langgraph`, `@langchain/core`, `@langchain/google-genai`, a SQLite checkpointer, `vitest` + coverage, `playwright`, `drizzle-kit`. Anything else → backlog, do not install. |
| A2 | Auth model? (AGENTS §6.3 names this a pause case) | No SaaS, no external IdP. Env-gated `MANOR_API_TOKEN` (optional `Authorization: Bearer` check) + `Origin`/`Host` allowlist + in-process rate limit; `ALLOW_LOCAL_NO_AUTH=true` stays the dev default. |
| A3 | Custom `.glb` persistence: IndexedDB vs server blob? (explicit pause case) | IndexedDB, client-side, key `manor.custom-glb`. Rationale: the binary is only ever rendered client-side; zero schema change; fully reversible. |
| A4 | Breaking SQLite schema change? | Forbidden, full stop. Additive columns/migrations + `ManorState.version` bump only (AGENTS §3.1). |
| A5 | Two materially different architectures still tie? | Choose the smaller diff and the more reversible path; one ledger line; continue. |
| A6 | Removing a user-facing feature / changing art direction / default room coordinates? | Never. If a finding seems to require it, reinterpret the finding until it doesn't. |
| A7 | Git actions? | This prompt is the user's instruction to commit: after every green phase gate, commit on the current branch (`<phase>/<F-XX> <title>`). No push, no PR, no branch switching (AGENTS §6.2). |
| A8 | Model & prompt choices? | Read `process.env.GEMINI_MODEL` with one shared default constant; per-role temperature/token caps from review §5.2; all prompts versioned under `lib/prompts/` per AGENTS §3.5. |

# CLEAN CODE ARCHITECTURE — TARGET LAYERS & DEPENDENCY RULE
Source dependencies point INWARD only. Every file you touch declares its layer; importing outward is a defect.

| Layer | Contents | Target paths | May import |
|---|---|---|---|
| **Domain** | Entities & value objects (`Manor`, `Room`, `Note`, `Task`, `Workflow`, `Fairy`), domain rules (HITL gating invariants, ID generation, 3D/prompt budget constants), pure functions | `lib/domain/**` (new) | nothing outside `lib/domain` |
| **Application** | Use cases (`hydrateManor`, `saveManor`, `runWorkflow`, `resolveHitl`, …), port interfaces (`ManorRepository`, `CheckpointStore`, `LLMGateway`, `IdGen`, `Clock`), DTOs | `lib/application/**` (new) | domain |
| **Interface adapters** | Next.js route handlers as thin controllers, React drawers as view adapters, request/response mappers | `app/api/**`, `components/**` | application, domain |
| **Frameworks & drivers** | Drizzle/libSQL, Gemini/LangGraph + prompts, Three.js, IndexedDB | `lib/db/**`, `lib/ai/**`, `lib/prompts/**`, `lib/three/**`, `lib/adapters/**` | implement application ports; never reached directly by domain |

Rules:
- A route handler validates (zod) → invokes exactly one use case → maps the result. No business logic in `app/api/**`.
- `lib/db`, Gemini, and Three.js are replaceable drivers behind ports; domain code never imports `three`, `next`, `drizzle-orm`, `@libsql/client`, or `@google/genai`.
- **Enforce mechanically:** add `no-restricted-imports` path groups to `eslint.config.mjs` so a wrong-way import FAILS lint. This lint rule is your architecture reviewer and replaces all human layer-review gates.
- Migration style: **strangler, never big bang.** Each finding moves only the code it touches into the right layer; untouched leftovers go to the Layer Debt section of the decision ledger. No reformatting, no splitting files a finding doesn't require.

# PLANNING PROTOCOL (first reply, then execute — no confirmation gate)
1. Build wave order: Phases 1→4 from review §6; inside each phase, order by dependency (F-04's shared `zod` schema module before F-06/F-11 reuse; F-03 persistence fields before F-10).
2. For each finding, auto-generate a Task Brief from AGENTS §6.5 with acceptance criteria copied verbatim from the finding — you are both author and approver of the brief.
3. Write `docs/review/execution-plan.md`: one row per finding — ID, wave order, files, target layer, verification commands, status (`TODO | WIP | GREEN | BLOCKED`).
4. Begin Phase 1 immediately. A reply that only restates the plan without starting execution is a failure mode.

# EXECUTION & SELF-HEAL LOOP (per finding)
1. Minimal focused edit (AGENTS §6.1.3) honoring invariants §3 and budgets §5.
2. Run the AGENTS §2 verification row for that change type (`tsc --noEmit`, `lint`, targeted check).
3. FAIL → read the real error, fix, re-run. Maximum 3 attempts per finding.
4. Still failing → mark `BLOCKED` with the exact command and error in the ledger, quarantine dependent rows, jump to the next independent finding. Never fabricate a PASS; `NOT RUN` requires a concrete reason (AGENTS §2).
5. **Phase gate:** when every row is `GREEN` or `BLOCKED-with-reason`, run the FULL matrix (`tsc`, `lint`, `build`, plus phase-specific targeted checks: round-trip save/reload/reset for Phase 1, `python3 -m py_compile` + `tsc` on exported files for F-05, WebGL budget assertions for Phase 3). Green → commit (A7) → emit the AGENTS §6.4 Handoff Report → advance.

# DECISION LEDGER — THE HITL REPLACEMENT
Append-only `docs/review/decision-ledger.md`, one line per non-trivial decision: `ID | Finding | Decision | Rationale | Rejected alternatives | Date`.
- Covered by the charter (A1–A8): apply, log, continue.
- Not covered: tie-break on "reversible, smaller diff, preserves user data", log, continue.
- **Only three red lines may stop you**, and only when the charter default is genuinely unsafe: (1) a schema change that would destroy existing user rows; (2) shipping a secret or an auth bypass as a production default; (3) deleting a user-facing feature. In every other case: decide, log, proceed. The human reads the ledger asynchronously — silence is never a gate.

# TESTS = THE APPROVAL SIGN-OFF
F-14's pyramid is your reviewer: unit tests (schemas, exporter, themes), DB/API integration against a temp SQLite file, mocked-model graph contract tests (including "zero `suggestedTasks` when `needsHumanInput: true`"), and Playwright smoke for the data-loss scenarios (theme persistence across reload, Floor 3 toggle preserving Observatory notes, malformed workflow import). Land the CI workflow (F-16) early in Phase 4 so every later change is machine-verified. A finding is `GREEN` only when its acceptance criteria are asserted by a command, never by prose.

# CONTEXT DISCIPLINE (efficiency budget)
- Read only the ownership-map files required by the current finding; never load `lib/three/manor-builder.ts` unless the finding names it.
- One coherent change per commit; no drive-by refactors, no unrelated renames, no lockfile churn beyond A1's approved set.
- Couple only strictly linked findings (e.g., the shared `zod` module); otherwise keep findings independent so one `BLOCKED` never stalls a wave.

# OUTPUT CONTRACT
1. First reply: `docs/review/execution-plan.md` created, Phase 1 started.
2. Per phase: the exact AGENTS §6.4 Handoff Report (all sections, `NOT RUN` where true).
3. Final reply: all four phases `GREEN`/`BLOCKED`, a new changelog row in this review doc, and a three-bullet summary — findings closed, findings blocked (with exact errors), layer debt remaining.
````

---

## 8. Changelog

| Version | Date (UTC) | Summary |
| --- | --- | --- |
| `0.1.2` | `2026-12-15` | Phase 1 executed (F-02, F-03, F-04, F-10 GREEN at `dd93f6a`): hydration guard, `themeId`/`hitl`/`isIntake` persistence + revision CAS, zod/auth/rate-limit guards, Floor-3/GLB/ID/HITL client fixes, CCA layers (`lib/domain`, `lib/application`, `lib/adapters`), 52-test vitest suite; execution-status table added to §6. |
| `0.1.1` | `2026-12-15` | Added §7 Master Autonomous Execution Prompt: pre-authorized decision charter (A1–A8), Clean Code Architecture layer map with lint-enforced dependency rule, strangler migration policy, self-heal execution loop, decision ledger replacing HITL gates, and tests-as-sign-off output contract. |
| `0.1.0` | `2026-12-15` | Initial comprehensive static repository audit covering 16 prioritized findings (P0–P3), current-vs-promised capability matrix, strategic insights, 3D & prompt budgets, and 4-phase execution roadmap. |
