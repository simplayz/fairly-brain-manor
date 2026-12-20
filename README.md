# Storybook Manor — 3D Second Brain

An explorable, multi-floor procedural 3D storybook manor knowledge base built with **Next.js 15**, **React 19**, **Three.js**, **Drizzle ORM + libSQL/SQLite**, and **OpenCode Go (`@langchain/openai`)**. Each room pairs a customizable 3D interior with a dedicated knowledge vault (notes, resources, tasks) and sub-agent persona, guided by a customizable voxel fairy supervisor and an interactive **LangGraph `StateGraph`** studio.

> **Engineering Review & Roadmap:** A full static audit with 16 prioritized findings (bugs, security, LangChain enhancements, 3D budgets, tests, and DX) lives in [`docs/review/20261215-2310-repository-review-v0.1.0.md`](./docs/review/20261215-2310-repository-review-v0.1.0.md).
>
> **Execution Status:** The roadmap is being executed autonomously per the review's §7 master prompt — plan: [`docs/review/execution-plan.md`](./docs/review/execution-plan.md), decisions: [`docs/review/decision-ledger.md`](./docs/review/decision-ledger.md). **All 16 findings (F-01…F-16) GREEN — see the plan for per-finding evidence.**

---

## Table of Contents

- [Current Status](#current-status)
- [Features](#features)
- [Architecture & Diagrams](#architecture--diagrams)
  - [1. Component Diagram](#1-component-diagram)
  - [2. Application & Orchestration Workflow](#2-application--orchestration-workflow)
  - [3. Illustrative LangGraph StateGraph](#3-illustrative-langgraph-stategraph)
  - [4. Feature Mindmap](#4-feature-mindmap)
  - [5. Use Case Diagram](#5-use-case-diagram)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Controls & Shortcuts](#controls--shortcuts)
- [API Reference](#api-reference)
- [Database Schema](#database-schema)
- [Project Structure](#project-structure)
- [Known Limitations](#known-limitations)

---

## Current Status

This repository is an active early-stage prototype. The table below distinguishes what works end-to-end today from what is currently simulated or session-only:

| Area | Status | Notes |
| --- | --- | --- |
| Procedural 3D manor, floor cutaways, themes & furniture | **Implemented** | Built with Three.js (`lib/three/*`), 5 themes, 16-item catalog; desktop ≤250k tris / 180 calls, mobile ≤80k / 80, software WebGL ≤60k / 80. Coarse-pointer/software tiers use mobile LOD + batching, capped DPR/shadows, and 2/0 point lights (desktop: 4); desktop caches static shadows between scene edits. Built-in fairy budgets are ≤12k desktop (normal/curious+badge/happy), ≤5k mobile, and ≤2k software. |
| Voxel fairy avatar customization & `.glb` export | **Implemented** | `GLTFExporter` exports binary `.glb` directly from the live rig |
| Custom `.glb` fairy upload | **Implemented** | Binary persists in IndexedDB with size + magic-byte validation (≤10 MB) and restores on load; filename also saved to SQLite (F-10) |
| Room knowledge vaults (notes, resources, tasks, prompts) | **Implemented** | Persisted to SQLite/libSQL via debounced `PUT /api/manor` |
| Visual `StateGraph` canvas & TS / Python / JSON export | **Implemented** | Drag nodes, connect conditional edges, auto-layout, import/export |
| LangGraph runtime execution | **Implemented** | Real `@langchain/langgraph` `StateGraph` with SSE streaming, tools executing against SQLite, and a persisted libSQL checkpointer (interrupt/resume + cross-restart); live OpenCode calls need `OPENCODE_API_KEY` — tests mock the model (F-01) |
| Node tools and read-only VFS | **Partial** | Configured tools execute during graph runs; subagent nodes run through DeepAgents (`createDeepAgent`) with a room-scoped read-only backend, strict tool allowlists and tool budgets. Opt-in VFS tools are room-scoped and read-only; legacy tools have broader access. |
| Chat diagrams & fairy actions | **Implemented** | Fenced/uploaded SVG validated and rendered inert with SVG/PNG export; bounded Mermaid subset; xyflow graphs with diff-reviewed fence editing; task/note create and update suggestions review-before-apply with idempotent receipts. Bounds and rejections are listed under Known Limitations. |
| Guided planning & selected-only follow-up | **Implemented** | Editable plan/reflection drafts with explicit send; stateless `POST /api/planning` selected-only requests. No reminders or automatic follow-ups are scheduled. |
| Human-in-the-Loop (HITL) intake & approval UI | **Implemented** | `needsHumanInput` interrupts suspend in the checkpointer; approve/dismiss replies resume the run; pending flags round-trip SQLite (F-01/F-06/F-10) |
| Child-friendly UI & scoped Pip (R-03) | **Implemented locally; review/live safety evaluation pending** | Signed child/adult sessions, a fixed default-only room/graph/tool boundary, projected SSE, and an output backstop, plus read-aloud, first-run tour, comfortable text/tap targets, ambient nudges, and adult-approved picture input. Production child prompts use `child-mode.v2.ts`; vision remains gated by `MULTIMODAL_MODEL`. Live provider safety/privacy and comprehensive accessibility are **NOT RUN**. |

---

## Features

### Default Manor Rooms
| Room | ID | Floor | Default Sub-Agent | Purpose |
| --- | --- | :---: | --- | --- |
| **Library Hall** | `library` | 1 | Research Librarian | Timeless references, reading summaries, research notes |
| **Cozy Parlor** | `parlor` | 1 | Daily Planner | Daily priorities, weekly reviews, routines, focus blocks |
| **VFS Vault** | `turret` | 1 | VFS Curator | Staged links, snippets, virtual filesystem path map (`/library/`, `/parlor/`, `/vfs/`, `/atelier/`, `/basement/`) |
| **Atelier Studio** | `atelier` | 2 | DeepAgent Orchestrator | Sprint goals, workflow blueprints, cross-room synthesis |
| **Sky Observatory** *(optional)* | `observatory` | 3 | Strategy Seer | Long-horizon 90-day outcomes and roadmaps (toggleable in Customizer) |
| **Garden Annex N** *(custom)* | `annex-*` | 1 | Annex Agent N | User-created annex rooms that can be added or removed |

### Core Capabilities
- **3D Diorama Viewport (`ManorViewport`):** Procedural hillside, instanced bell-cast clay shingles, arched windows, climbing ivy, wildflowers, animated chimney smoke, `RoomEnvironment` PBR reflections, 3 lighting moods (`daylight`, `sunset`, `twilight`), floor cutaway switcher (`All`, `F1`, `F2`, `F3`), and camera presets. Desktop, coarse-pointer mobile, and software-WebGL tiers apply renderer-specific DPR/shadow, geometry LOD/batching, fixed point-light budgets (4/2/0), and built-in fairy limits (desktop ≤12k across normal/curious-with-badge/happy, mobile ≤5k, software ≤2k triangles); desktop's static shadow map is refreshed on scene/floor changes and cached between edits. Budgets are covered by node-side tests plus Playwright mobile and desktop-tier profile checks. Software WebGL also uses `fenceSync` pacing.
- **5 Storybook Color Themes (`lib/themes.ts`):** `Rosewater Cottage`, `Matcha Botanical`, `Amber Autumn`, `Twilight Enchanted` (dark), and `Mistfjord Porcelain` — coordinating sky/fog, lighting, roof shingles, exterior plaster, shutters, room harmony, and dock/chat UI tokens.
- **Manor & Furniture Customizer (`CustomizeDrawer`):** Rename rooms, choose from 5 procedural floor textures (`oak`, `birch`, `terracotta`, `moss_stone`, `slate`), swap wall/trim/rug/roof swatches, adjust room lantern glow, add/remove custom annex rooms, toggle Floor 3, and place/move/rotate/scale/recolor/duplicate/delete from a **16-item catalog** (`bookshelf`, `scroll_rack`, `easel`, `worktable`, `round_table`, `sofa`, `chair`, `stool`, `tea_table`, `chest`, `lantern`, `floor_lamp`, `mushroom_lamp`, `plant_pot`, `crystal_orb`, `globe`; 25 items placed by default across the manor including 2 in the Observatory).
- **Voxel Fairy Avatar & GLB Pipeline (`FairyDrawer`, `fairy-avatar.ts`):** Customize name, persona, hair (`buns`, `bob`, `pixie`, `crown`), wings (`butterfly`, `moth`, `leaf`, `starlight`), wand (`star`, `acorn`, `crystal`, `quill`), voxel detail (`fine`, `chunky`), color swatches, scale (`0.65x–1.65x`), flutter speed (`0.4x–2.2x`), and orbiting sparkles. Expressive states (`normal`, `curious` with floating 3D `?` badge, `happy`, `thinking`) and interaction modes (`roam`, `chat`, `hitl`). Export to `.glb` or load a custom `.glb` with optional nearest-neighbor/flat-shading pixelization.
- **Knowledge Vault (`KnowledgeDrawer`):** Per-room markdown notes (search, tags, pin/unpin, inline edit), typed resources (`link`, `doc`, `book`, `snippet`), prioritized tasks (`high`, `medium`, `low`, due date, completion toggle), and editable sub-agent name/role/system prompt.
- **Supervisor Intake & HITL Chat (`FairyChatBox`):** Click the 3D fairy to bring her beside the camera. Supports `intake`, `workflow`, `chat`, and `hitl_reply` modes, expandable workflow step traces, clickable visited-room chips, one-click add-task / save-note buttons, and interactive HITL approval cards (requirements list, selectable decision options, optional guidance input, approve/skip).
- **LangGraph `StateGraph` Studio (`WorkflowDrawer`, `langgraph-export.ts`):** Expandable split-pane node canvas supporting 7 node types (`start`, `router`, `subagent`, `tool`, `review`, `synthesizer`, `end`), drag positioning, conditional edge creation, auto-layout, node inspector, JSON import, and live code export (copy or download) to **TypeScript (`@langchain/langgraph`)**, **Python (`langgraph`)**, and **JSON Schema (`langgraph.stategraph/v1`)**.
- **SQLite / libSQL Persistence (`lib/db/`):** Local SQLite (`file:./data/manor.db`) or remote libSQL/Turso via `@libsql/client` and Drizzle ORM, auto-seeded on first request with debounced 650ms client auto-save and one-click reset.

### Child-Friendly Mode (P1–P10)

A kid-facing layer that makes the manor intuitive for children and gently pulls them toward learning and assistance. It is on by default and degrades gracefully when no child-friendly configuration is present.

#### Scoped Pip trust and data boundary (R-03)

- **Sessions, not age verification:** `MANOR_API_TOKEN` is required. `GET /api/session` issues a stateless, HMAC-signed child capability cookie with a fixed seven-day expiry; this does not verify a child's age or identity. The parent token exchanged at `POST /api/parent/session` issues an adult cookie for eight hours. Both cookies are `HttpOnly; Secure; SameSite=Strict; Path=/`. Adult API routes accept the adult cookie or bearer token; the child agent accepts only the child cookie. There is no anonymous local opt-out.
- **Server-derived content and tools:** a fresh `POST /api/child/agent` accepts only a bounded goal, an optional allowlisted `roomId` (`library`, `parlor`, `turret`, or `atelier`; default `atelier`), and the bounded image shape. The server clones one shipped default room and fixes the graph to start → router → one room subagent → synthesizer → end. Only `route_classifier`, `search_room_notes`, `read_resources`, and `list_tasks` are allowlisted. Saved/custom manor notes, profile facts, custom rooms, the hidden Observatory, adult workflow controls, and saved chat history are not child inputs; only the cloned shipped default-room content is used.
- **Bounded resume:** a child resume contains only its UUID `threadId` and a supervisor reply/selected option. The route requires the same child session, room, scope version, and fingerprint, then reads the pending supervisor interrupt from the checkpoint. Missing, malformed, completed, or kind-mismatched state fails closed; clients cannot supply a fresh thread ID, review resume, room array, workflow, or consent flags.
- **Pictures and assurance:** picture sharing requires both valid child and adult credentials. Image bytes reach the model only when `MULTIMODAL_MODEL` is configured; otherwise the run uses a text fallback. The output guard and SSE projection are backstops, not proof of safety. Live provider safety/privacy evaluation remains **NOT RUN**, so this capability is not claimed to be comprehensively child-safe.
- **Hosted assurance gate:** the [proposed migration and live-verification plan](./docs/change-requests/CR-001-hosted-verification-plan.md) defines the required staging, synthetic-data, backup/rollback, provider, human-review, and retention evidence. It is **NOT RUN** and requires owner inputs plus separate action approval.

#### Learning and accessibility affordances

- **Kid-simplified prompts & greeting (`lib/prompts/child-mode.v2.ts`):** A versioned instruction layer adds a warm, age-appropriate fairy voice, short sentences, and learning-friendly framing on top of the existing workflow prompts (the `<untrusted_*>` room-data delimiters are preserved). A first-run greeting invites the child in.
- **Read-aloud (Web Speech API):** The fairy's answers can be spoken aloud in the browser with no new dependency; toggle on/off from the chat.
- **First-run tour:** A one-time, dismissible tour (remembered via `localStorage`) introduces the fairy, rooms, and how to ask for help.
- **Advanced-controls opt-out:** Power-user controls (raw workflow JSON, profile proposals, etc.) are hidden behind an "Advanced controls" toggle so children see a calmer surface by default.
- **Safety output guard:** Kid-mode runs pass through a conservative unsafe-content backstop that replaces clearly unsafe final answers with a safe canned reply and drops suggestions (the prompt layer is the primary defense).
- **Big Text & tap targets (P8):** A "Big Text" dock toggle adds a comfortable text scale (`.text-comfortable`), and primary actions carry a `.tap-target` minimum 44px hit area for small hands / touch.
- **Ambient idle fairy nudges (P10):** When a child goes idle (~3 min) the fairy floats a gentle, always-dismissible hint (CSS-only animation, kid-only, at most one per ~3 min, and paused during agent runs or celebrations).
- **Multimodal drawing/photo input (P9):** The composer paperclip accepts a drawing or photo (PNG/JPG/WebP up to 5 MB, or SVG) with an inline preview. Scoped Pip requires valid child **and** adult credentials before accepting it. The image is forwarded to a vision-capable model **only when `MULTIMODAL_MODEL` is set**; otherwise the fairy returns a friendly text fallback (`CHILD_VISION_FALLBACK`) and asks the child to describe the picture, without forwarding image bytes to the model. Vision guidance lives in the versioned `lib/prompts/child-vision.v1.ts`.

---

## Architecture & Diagrams

### 1. Component Diagram

High-level runtime architecture connecting the React client, procedural Three.js engine, Next.js App Router API routes, persistence layer, and external AI/storage services.

```mermaid
flowchart TB
    subgraph Browser["Browser Client (Next.js App Router / React 19)"]
        Page["app/page.tsx<br/>HomePage"]
        App["components/ManorApp.tsx<br/>Root State, Auto-Save, Hotkeys, Agent Runner"]

        subgraph Drawers["UI Overlays & Drawers"]
            Dock["Bottom Control Dock &<br/>Theme / Floor / Mood Switcher"]
            KD["KnowledgeDrawer.tsx<br/>Notes, Resources, Tasks, Sub-Agent"]
            CD["CustomizeDrawer.tsx<br/>Themes, Rooms, 16-Item Catalog"]
            FD["FairyDrawer.tsx<br/>Avatar Style & GLB Import/Export"]
            WD["WorkflowDrawer.tsx<br/>StateGraph Canvas & Code Export"]
            FC["FairyChatBox.tsx<br/>Supervisor Intake & HITL Cards"]
            MD["MarkdownText.tsx<br/>Inline Markdown Renderer"]
        end

        subgraph ThreeEngine["3D Rendering Engine (Three.js)"]
            VP["ManorViewport.tsx<br/>WebGLRenderer, OrbitControls, Raycaster, Loop"]
            MB["lib/three/manor-builder.ts<br/>Manor Shell, Roofs, Rooms, Atmosphere"]
            FN["lib/three/furniture.ts<br/>16 Procedural Furniture Props"]
            FA["lib/three/fairy-avatar.ts<br/>Voxel Rig, GLTFExporter, GLTFLoader"]
            GH["lib/three/geometry-helpers.ts<br/>Bell-Cast Roof, Shingles, Terrain, Foliage"]
            TX["lib/three/textures.ts<br/>10 Procedural CanvasTextures"]
        end

        subgraph SharedLib["Shared Client/Server Modules"]
            Types["lib/types.ts"]
            Defaults["lib/default-data.ts"]
            Themes["lib/themes.ts"]
            Exporter["lib/langgraph-export.ts<br/>TS / Python / JSON Codegen"]
        end
    end

    subgraph Server["Next.js Server (Node.js Runtime)"]
        ManorAPI["app/api/manor/route.ts<br/>GET / PUT / POST reset"]
        AgentAPI["app/api/agent/route.ts<br/>POST Orchestration Endpoint"]
        DB["lib/db/index.ts<br/>Init, Seed, Read, Transactional Write"]
        Schema["lib/db/schema.ts<br/>Manor & Profile Tables"]
    end

    subgraph External["External & Local Storage"]
        SQLite[("SQLite / libSQL / Turso<br/>file:./data/manor.db")]
        Gemini["OpenCode Go API<br/>@langchain/openai"]
        LocalFS["User Local Filesystem<br/>.glb / .ts / .py / .json"]
    end

    Page --> App
    App --> Dock
    App --> KD
    App --> CD
    App --> FD
    App --> WD
    App --> FC
    App --> VP
    KD --> MD
    WD --> MD
    FC --> MD
    WD --> Exporter
    Exporter --> LocalFS
    FD --> LocalFS

    VP --> MB
    VP --> FA
    VP --> TX
    MB --> FN
    MB --> GH
    FN --> GH
    FA --> LocalFS

    App --> Types
    App --> Defaults
    App --> Themes

    App -->|"GET / PUT / POST JSON"| ManorAPI
    App -->|"POST JSON"| AgentAPI
    ManorAPI --> DB
    DB --> Schema
    DB --> Defaults
    DB -->|"libSQL client"| SQLite
    AgentAPI -->|"OpenAI-compatible chat completions"| Gemini

    style Browser fill:#f6efe4,stroke:#b8a690,color:#2b221b
    style Drawers fill:#efe5d6,stroke:#b8a690,color:#2b221b
    style ThreeEngine fill:#e4ecdf,stroke:#6e8a64,color:#23301f
    style SharedLib fill:#ece6f0,stroke:#8b789c,color:#2d2436
    style Server fill:#e2eaf0,stroke:#5d7b94,color:#1f2e3b
    style External fill:#f0e4df,stroke:#a3705c,color:#38231b
```

---

### 2. Application & Orchestration Workflow

Simplified runtime sequence for hydration, checkpointed HITL and reviewed actions. The actual agent endpoint streams lifecycle events over SSE; see the API reference for scoped planning and profile endpoints.

```mermaid
sequenceDiagram
    actor User
    participant VP as ManorViewport (3D)
    participant App as ManorApp
    participant ManorAPI as /api/manor
    participant DB as SQLite / libSQL
    participant AgentAPI as /api/agent
    participant LLM as OpenCode Go API

    rect rgb(242, 236, 226)
        Note over App,DB: 1. Initial Hydration & Auto-Save
        App->>ManorAPI: GET /api/manor
        ManorAPI->>DB: ensureManorDb() & read manor state (seed if empty)
        DB-->>ManorAPI: ManorState (upgrade if version below 5)
        ManorAPI-->>App: 200 OK (ManorState)
        App->>VP: Render rooms, items, theme, fairy
        Note over App,DB: Any later edit triggers 650ms debounced PUT /api/manor
    end

    rect rgb(232, 240, 228)
        Note over User,LLM: 2. Supervisor Intake & HITL Pause
        User->>VP: Click 3D pixel fairy (or submit in WorkflowDrawer)
        VP->>App: onClickFairy() → mode: chat, expression: happy
        User->>App: Submit goal (e.g. "Plan my week, ask me first")
        App->>AgentAPI: POST /api/agent { goal, rooms, workflow, fairy, mode: intake }
        AgentAPI->>LLM: Structured router call with bounded room context
        LLM-->>AgentAPI: { needsHumanInput: true, hitlRequest, steps[0..0] }
        AgentAPI-->>App: SSE interrupt event with thread ID
        App->>VP: mode: hitl, expression: curious (fairy flies close with "?" badge)
    end

    rect rgb(228, 236, 244)
        Note over User,DB: 3. HITL Resume & Action Capture
        User->>App: Pick option + optional note → Approve & Continue
        App->>AgentAPI: POST /api/agent { threadId, resume, ... }
        AgentAPI->>LLM: Resume checkpoint and invoke configured nodes
        LLM-->>AgentAPI: { finalResponse, steps[], suggestedTasks[], suggestedNote? }
        AgentAPI-->>App: SSE done event (completed plan)
        loop For each step in steps (900ms delay)
            App->>VP: flyFairyToRoom(step.roomId) & highlight activeNodeId
        end
        User->>App: Click "+ Task" / "Save Note"
        App->>ManorAPI: PUT /api/manor (debounced 650ms)
        ManorAPI->>DB: Transactional snapshot with revision check
    end
```

---

### 3. Illustrative LangGraph `StateGraph`

Illustrative routing topology: the application compiles user-configured graphs and streams execution events with checkpointed `interrupt()` / `Command({ resume })`. The diagram is not a security guarantee: scoped VFS tools restrict room reads, while legacy tools and supervisor context have broader access. Node labels in the diagram (for example `commit_mutations_node`) are illustrative names, not the exact identifiers of the shipped default workflow.

```mermaid
flowchart LR
    START_NODE(("START"))
    ROUTER["intake_router<br/>(temp 0.0 · structured output)<br/>Classify intent & check ambiguity"]
    INTAKE_HITL{"hitl_clarify<br/>interrupt()"}

    subgraph SubAgents["Room-Scoped Sub-Agents (parallel Send fan-out when route = all)"]
        direction TB
        LIB["librarian_node<br/>Room: library<br/>Tools: search_room_notes,<br/>read_resources"]
        PAR["planner_node<br/>Room: parlor<br/>Tools: list_tasks,<br/>prioritize_matrix"]
        VFS["vfs_curator_node<br/>Room: turret (VFS Vault)<br/>Tools: vfs_ls, vfs_read,<br/>vfs_tag_resource"]
        OBS["strategy_seer_node<br/>Room: observatory (optional F3)<br/>Tools: read_goals,<br/>search_room_notes"]
    end

    SYNTH["synthesizer_node<br/>(temp 0.3 · Atelier Studio)<br/>Merge roomFindings → finalPlan,<br/>suggestedTasks, suggestedNote"]
    REVIEW_HITL{"hitl_review<br/>interrupt()<br/>Approve plan / mutations"}
    COMMIT["commit_mutations_node<br/>Optional tool execution<br/>(write approved tasks/notes/VFS)"]
    END_NODE(("END"))

    CP[("SQLite / libSQL<br/>Checkpointer<br/>thread_id + state snapshots")]
    SSE[["SSE Event Stream<br/>node_start / node_end /<br/>interrupt / token / done"]]

    START_NODE --> ROUTER
    ROUTER -->|"ambiguous / ask first"| INTAKE_HITL
    INTAKE_HITL -->|"Command resume"| ROUTER
    INTAKE_HITL -.->|"dismissed"| END_NODE

    ROUTER -->|"route: research / all"| LIB
    ROUTER -->|"route: planning / all"| PAR
    ROUTER -->|"route: harvest / all"| VFS
    ROUTER -->|"route: strategy / all"| OBS

    LIB --> SYNTH
    PAR --> SYNTH
    VFS --> SYNTH
    OBS --> SYNTH

    SYNTH -->|"has review node"| REVIEW_HITL
    SYNTH -->|"no review node"| END_NODE
    REVIEW_HITL -->|"approved"| COMMIT
    REVIEW_HITL -->|"revise"| ROUTER
    REVIEW_HITL -.->|"rejected / view only"| END_NODE
    COMMIT --> END_NODE

    INTAKE_HITL <--> CP
    REVIEW_HITL <--> CP
    ROUTER -.-> SSE
    SubAgents -.-> SSE
    SYNTH -.-> SSE

    style START_NODE fill:#4d6b47,stroke:#2f442b,color:#ffffff
    style END_NODE fill:#5c5248,stroke:#362f29,color:#ffffff
    style ROUTER fill:#9c6f2d,stroke:#66471a,color:#ffffff
    style INTAKE_HITL fill:#b07b28,stroke:#6e4b14,color:#ffffff
    style REVIEW_HITL fill:#b07b28,stroke:#6e4b14,color:#ffffff
    style SubAgents fill:#f2e8ee,stroke:#9e6f84,color:#3d2430
    style LIB fill:#7d5368,stroke:#4f3240,color:#ffffff
    style PAR fill:#7d5368,stroke:#4f3240,color:#ffffff
    style VFS fill:#7d5368,stroke:#4f3240,color:#ffffff
    style OBS fill:#7d5368,stroke:#4f3240,color:#ffffff
    style SYNTH fill:#5b507a,stroke:#39314f,color:#ffffff
    style COMMIT fill:#426b6e,stroke:#284345,color:#ffffff
    style CP fill:#3d5a73,stroke:#26394a,color:#ffffff
    style SSE fill:#eef3f7,stroke:#5d7b94,color:#1f2e3b
```

#### Proposed `ManorBrainState` (`Annotation.Root`)
| Field | Type | Reducer | Notes |
| --- | --- | --- | --- |
| `messages` | `BaseMessage[]` | `messagesStateReducer` | Shared conversation & node history |
| `threadId` | `string` | overwrite | Links SSE session and checkpointer |
| `goal` | `string` | overwrite | Original user objective |
| `activeRoomId` | `string \| null` | overwrite | Focused 3D room context |
| `route` | `'research' \| 'planning' \| 'harvest' \| 'strategy' \| 'all'` | overwrite | Written by `intake_router` |
| `roomFindings` | `Record<string, RoomFinding>` | shallow merge | Keyed by `nodeId`; safe for parallel `Send` fan-out |
| `suggestedTasks` | `TaskDraft[]` | append (dedupe) | Cleared when `needsHumanInput` is true |
| `suggestedNote` | `NoteDraft \| null` | overwrite | Optional synthesized note |
| `hitlDecision` | `{ action, option?, note? } \| null` | overwrite | Populated via `Command({ resume })` |
| `finalPlan` | `string` | overwrite | Markdown response returned to the UI |

---

### 4. Feature Mindmap

Complete feature inventory across the repository.

```mermaid
mindmap
  root((Storybook Manor))
    3D Diorama Viewport
      Procedural Architecture
        Hillside & Sculpted Rocks
        Bell-Cast Shingled Roofs
        Arched Windows & Ivy Vines
        Wildflowers & Chimney Smoke
      Navigation & Views
        OrbitControls Drag & Zoom
        Camera Presets per Room
        Floor Cutaways All F1 F2 F3
        Cinema Mode Toggle H
      Lighting & Performance
        RoomEnvironment PBR
        Daylight Sunset Twilight
        Software WebGL Detection
        WebGL Context Lost Fallback
    Customization & Themes
      5 Theme Presets
        Rosewater Cottage
        Matcha Botanical
        Amber Autumn
        Twilight Enchanted
        Mistfjord Porcelain
      Rooms & Exterior
        Rename Rooms
        5 Floor Materials
        Wall Trim Rug Swatches
        Roof & Accent Shingles
        Lantern Glow Slider
        Floor 3 Sky Observatory
        Add or Delete Annex Rooms
      16-Item Furniture Catalog
        Knowledge: Bookshelf Scroll Rack Easel
        Furniture: Tables Sofa Chair Stool Chest
        Lighting: Lantern Floor Lamp Toadstool
        Decor: Plant Crystal Orb Globe
        Transform Recolor Move Room Duplicate
    Voxel Fairy & GLB
      Appearance
        4 Hair Styles
        4 Wing Styles
        4 Wand Types
        Fine or Chunky Voxels
        Skin Hair Dress Wing Swatches
      Motion & Expressions
        Scale & Flutter Speed
        Orbiting Pixel Sparkles
        WASD Arrows Space E Shift Q
        Normal Curious Happy Thinking
      GLB Model Pipeline
        Export Binary GLB
        Upload Custom GLB
        Pixelize Nearest Filter Toggle
        Reset to Built-In Voxel Fairy
    Knowledge Vaults
      Markdown Notes
        Create Edit Delete
        Search & Tag Filtering
        Pin to Top
      Resources
        Link Doc Book Snippet
        URL or Shelf Reference
        Summary for Sub-Agent
      Tasks
        High Medium Low Priority
        Due Date Picker
        Complete & Delete
      Sub-Agent Config
        Name & Role Summary
        Custom System Prompt
    Supervisor & HITL Chat
      Fairy Click Intake
      4 Modes: intake workflow chat hitl_reply
      HITL Approval Cards
        Requirements Checklist
        Selectable Decision Options
        Custom Guidance Input
        Approve or Skip
      Trace & Actions
        Expandable Step Trace
        Visited Room Jump Chips
        One-Click Add Task & Save Note
    LangGraph Studio
      Visual Node Canvas
        7 Node Types
        Drag & Drop Positioning
        Conditional Edge Wiring
        Auto Layout
        Expand or Shrink Drawer
      Import & Export
        Import Workflow JSON
        Export TypeScript LangGraph.js
        Export Python LangGraph
        Export JSON Schema v1
        Copy & Download
    Persistence & API
      SQLite or Remote libSQL Turso
      Drizzle ORM 8 Tables
      Auto-Seed & Version Upgrade
      Debounced 650ms Auto-Save
      Reset Manor to Defaults
```

---

### 5. Use Case Diagram

Actors, system boundary, and all supported use cases across the application (modeled in UML style with `<<include>>` and `<<extend>>` relationships).

```mermaid
flowchart LR
    User(["Actor:<br/>Knowledge Worker /<br/>Manor Owner"])
    Designer(["Actor:<br/>Workflow Designer"])
    Gemini(["External:<br/>OpenCode Go API"])
    DB(["External:<br/>SQLite / libSQL DB"])
    FS(["External:<br/>Local Filesystem"])

    subgraph System["System Boundary: Storybook Manor (3D Second Brain)"]
        direction TB
        subgraph UC_Explore["3D Exploration & View"]
            UC1(["Explore 3D Manor &<br/>Switch Floor Cutaways"])
            UC2(["Fly Fairy Manually or<br/>Click Room to Focus"])
            UC3(["Switch Theme &<br/>Lighting Mood"])
            UC4(["Toggle Cinema Mode HUD"])
        end

        subgraph UC_Customize["Manor & Avatar Customization"]
            UC5(["Customize Room Surfaces,<br/>Lighting & Roofs"])
            UC6(["Toggle Floor 3 or<br/>Manage Annex Rooms"])
            UC7(["Place, Transform, Recolor<br/>or Remove Furniture"])
            UC8(["Customize Voxel Fairy<br/>Style & Persona"])
            UC9(["Export or Upload<br/>Custom GLB Avatar"])
        end

        subgraph UC_PKM["Room Knowledge Management"]
            UC10(["Create, Edit, Search &<br/>Pin Markdown Notes"])
            UC11(["Manage Room Resources"])
            UC12(["Manage Prioritized Tasks"])
            UC13(["Configure Room<br/>Sub-Agent Prompt"])
        end

        subgraph UC_Agent["AI Orchestration & HITL"]
            UC14(["Submit Goal via Fairy Chat<br/>or Workflow Bar"])
            UC15(["Review & Approve/Skip<br/>HITL Request"])
            UC16(["Inspect Executed Trace &<br/>Jump to Visited Rooms"])
            UC17(["Accept Suggested Tasks<br/>or Save Suggested Note"])
        end

        subgraph UC_Graph["LangGraph Studio & Persistence"]
            UC18(["Build & Edit StateGraph<br/>Nodes & Edges"])
            UC19(["Import Workflow JSON"])
            UC20(["Export StateGraph to<br/>TS / Python / JSON"])
            UC21(["Hydrate, Auto-Save or<br/>Reset Manor State"])
        end
    end

    User --> UC1
    User --> UC2
    User --> UC3
    User --> UC4
    User --> UC5
    User --> UC6
    User --> UC7
    User --> UC8
    User --> UC9
    User --> UC10
    User --> UC11
    User --> UC12
    User --> UC13
    User --> UC14
    User --> UC15
    User --> UC16
    User --> UC17
    User --> UC21

    Designer --> UC13
    Designer --> UC18
    Designer --> UC19
    Designer --> UC20
    Designer --> UC14

    UC14 -.->|"«include»"| UC16
    UC15 -.->|"«extend»"| UC14
    UC17 -.->|"«extend»"| UC14
    UC5 -.->|"«include»"| UC21
    UC7 -.->|"«include»"| UC21
    UC10 -.->|"«include»"| UC21
    UC12 -.->|"«include»"| UC21
    UC18 -.->|"«include»"| UC21

    UC14 --> Gemini
    UC15 --> Gemini
    UC21 --> DB
    UC9 --> FS
    UC19 --> FS
    UC20 --> FS

    style User fill:#4d6b47,stroke:#2f442b,color:#ffffff
    style Designer fill:#7d5368,stroke:#4f3240,color:#ffffff
    style Gemini fill:#3d5a73,stroke:#26394a,color:#ffffff
    style DB fill:#5c5248,stroke:#362f29,color:#ffffff
    style FS fill:#5c5248,stroke:#362f29,color:#ffffff
    style System fill:#faf4ea,stroke:#b8a690,color:#2b221b
    style UC_Explore fill:#edf2e8,stroke:#8ea885,color:#23301f
    style UC_Customize fill:#f5ece6,stroke:#c29d86,color:#38261c
    style UC_PKM fill:#eef0f5,stroke:#8b9bb5,color:#1f2838
    style UC_Agent fill:#fbf3e0,stroke:#cfa85d,color:#3d2d0f
    style UC_Graph fill:#f0eaf5,stroke:#9c88b0,color:#2e2238
```

---

## Tech Stack

- **Framework:** Next.js 15 (`App Router`, `output: 'standalone'`), React 19, TypeScript 5.9 (`strict: true`)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/postcss`), `tw-animate-css`, Google Fonts (`Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono`), `lucide-react`
- **3D Rendering:** Three.js (`^0.187.0`) — `OrbitControls`, `RoomEnvironment`, `RoundedBoxGeometry`, `GLTFExporter`, `GLTFLoader`
- **AI SDK:** `@langchain/openai` with `@langchain/langgraph`
- **Database:** Drizzle ORM (`^1.0.0-rc.6`) + `@libsql/client` (`^0.18.0`) (local SQLite or remote libSQL/Turso)
- **Package Manager:** `bun.lock` is checked in (Node.js 20+ with `npm` also works)

---

## Getting Started

### Prerequisites
- **Node.js 20+** (or **Bun 1.1+**)
- An OpenCode Go API key (`OPENCODE_API_KEY`)

### 1. Install dependencies
```bash
bun install
# or
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local` and set both `OPENCODE_API_KEY` (for live model calls) and a long random `MANOR_API_TOKEN` (for mandatory adult/session authentication):
```bash
cp .env.example .env.local
```

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `OPENCODE_API_KEY` | Yes (for live AI) | — | Server-side API key used by adult/child agent and planning model calls |
| `OPENCODE_MODEL` | No | `deepseek-v4.1-flash` | Model override for `POST /api/agent` and the LangGraph runtime (single constant in `lib/ai/model.ts`) |
| `MULTIMODAL_MODEL` | No | — | Optional vision-capable model used by the child-friendly drawing/photo input (P9). When unset, shared images fall back to a gentle text reply and are never sent to the model. |
| `OPENCODE_BASE_URL` | No | `https://opencode.ai/inference/go/openai/v1` | Server-side OpenAI-compatible endpoint override |
| `DATABASE_URL` | No | `file:./data/manor.db` | Local SQLite file path (`file:...`) or remote libSQL/Turso URL |
| `LIBSQL_AUTH_TOKEN` | No | — | Auth token for remote libSQL/Turso databases |
| `APP_URL` | No | — | Canonical deployment origin — added to the CSRF/Origin allowlist for mutating requests (F-04); same-host origins pass without it |
| `MANOR_API_TOKEN` | **Yes** | — | Server-only parent/bearer credential and domain-separated HMAC key-derivation input for signed adult/child sessions; rotating it invalidates existing sessions. There is no anonymous opt-out. |
| `MANOR_CHECKPOINT_DB` | No | `file:data/langgraph.db` | Persistent LangGraph checkpoints for adult/child HITL. Child metadata expires after seven days, but cleanup is request-driven; WAL, backups, replicas, and provider copies need separate retention controls. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | No | — | Full OTLP HTTP trace collector URL; trace export disabled when no endpoint is set |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | — | Alternative OTLP HTTP collector base URL |
| `OTEL_SERVICE_NAME` | No | `storybook-manor` | Service name on exported traces |

API requests and workflow/tool/provider operations use W3C trace context. API event logs are JSON with trace/span IDs when available; prompts, keys, request bodies and raw exceptions are not logged by this instrumentation. Trace export is opt-in via the endpoints above; configure collector security and retention for your deployment. The provider HTTP span measures time to response headers, not full streaming completion. HTTP request spans similarly end when the SSE response is returned; the child workflow span covers the streamed execution. Trace export is batched; buffered spans may be lost on abrupt process termination.

The configured model must support named tool choice for structured output. Models restricted to `tool_choice: auto` are not currently supported.


**Dependency security:** The npm lockfile uses an override to make Next.js 15 resolve PostCSS 8.5.35 instead of its vulnerable pinned 8.4.31. This is an application-level override outside Next's pinned dependency; rebuild and retest when upgrading Next, and remove it when the supported upstream dependency is patched. The override is verified with npm (`npm ci --legacy-peer-deps`); the checked-in Bun lockfile is not updated by npm, so Bun installs are not verified to receive this fix. The Tailwind packages are aligned at 4.1.18, whose oxide package no longer depends on the previously flagged `tar` package. At the last npm audit, both production and full dependency trees reported zero known advisories. Audit results change over time and do not prove absence of exploitable issues.

**Historical security fix:** Earlier revisions failed to authenticate `GET /api/manor`, exposing the complete manor snapshot. Restrict network access to older instances and review deployment logs/intermediary caches as appropriate; application traces alone do not establish whether data was accessed. The manor API sends `Cache-Control: no-store`, but that does not purge previously cached copies.

> **Security notice (R-03):** Manor, profile, and adult agent routes require an adult session cookie or `Authorization: Bearer <MANOR_API_TOKEN>`; the scoped child agent requires its own child cookie, and planning accepts either valid role. Authentication is mandatory in every environment—`ALLOW_LOCAL_NO_AUTH` is not a supported bypass. Routes retain deep `zod` validation, Origin/Host checks, bounded payloads, rate limits, and sanitized errors. The parent gate uses a shared deployment token, not per-user accounts, age verification, or a complete child-safety boundary; use HTTPS and an authenticating reverse proxy where individual accountability is required. Sessions are stateless: clearing a cookie does not revoke a copied credential or erase provider/database/browser copies.

### 3. Run the development server
```bash
bun run dev
# or
npm run dev
```
Open [http://localhost:3000](http://localhost:3000). Initial browser hydration requests `GET /api/session` for the scoped child capability. The first adult-authenticated `GET /api/manor` creates `./data/manor.db`, runs the schema DDL/migrations, and seeds the default manor; failed adult hydration never arms child/adult autosave.

#### Test from a phone on the same Wi-Fi

Plain-HTTP LAN pages are not secure browser contexts. The app can generate IDs with `getRandomValues()` there, but browsers will not store the mandatory `Secure` session cookie, so chat authentication requires HTTPS. For local phone testing, start Next.js with its development certificate:

```bash
npm run dev:https -- --hostname 0.0.0.0
```

Open `https://<laptop-LAN-ip>:3000` on the phone and trust the development certificate, or use a trusted HTTPS tunnel/reverse proxy. Check that the startup output says `https://`; if Next.js cannot obtain `mkcert`, it can fall back to HTTP, which will not authenticate phone chat.

If automatic certificate setup is unavailable, macOS/Linux users can provide a temporary OpenSSL certificate explicitly (replace the example address with the laptop's LAN IP):

```bash
LAN_IP=192.168.1.20
HTTPS_CERT_DIR="$(mktemp -d)"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
  -keyout "$HTTPS_CERT_DIR/key.pem" \
  -out "$HTTPS_CERT_DIR/cert.pem" \
  -subj "/CN=$LAN_IP" \
  -addext "subjectAltName=IP:$LAN_IP,DNS:localhost"
npm run dev:https -- --hostname 0.0.0.0 \
  --experimental-https-key "$HTTPS_CERT_DIR/key.pem" \
  --experimental-https-cert "$HTTPS_CERT_DIR/cert.pem"
```

Install and trust `cert.pem` on the phone (on iOS, also enable full trust for the certificate), then open `https://192.168.1.20:3000`. Keep the private key on the laptop. If `GET /api/session` returns 503, set a long random `MANOR_API_TOKEN` in `.env.local` and restart the server. Live answers also require `OPENCODE_API_KEY`. Plain `http://<laptop-LAN-ip>:3000` intentionally shows HTTPS guidance and keeps agent sending disabled; `http://localhost:3000` on the laptop remains supported.

### Available Scripts
```bash
npm run dev        # Start Next.js dev server
npm run dev:https  # Start Next.js dev server with a self-signed certificate
npm run build      # Production build
npm run start      # Serve production build
npm run lint       # Run ESLint across the repo
npm run typecheck  # Static typecheck (tsc --noEmit)
npm test           # Vitest unit and integration suite
npm run test:e2e   # Playwright browser suite
```
Avoid `npm run clean`: it deletes local build artifacts.

---

## Controls & Shortcuts

| Input | Action |
| --- | --- |
| **Left-drag** | Orbit 3D camera around the manor |
| **Right-drag** | Pan camera |
| **Scroll wheel / pinch** | Zoom in and out (distance `5.5–46`) |
| **Click fairy** | Open supervisor intake & HITL chat (fairy flies close to camera) |
| **Click furniture item** | Select item and open Customizer drawer (when no drawer is open) |
| **Click room floor** | Fly fairy to room and open Knowledge drawer (when no drawer is open) |
| **`W` / `A` / `S` / `D` or Arrow keys** | Fly fairy horizontally in world space |
| **`Space` / `E`** | Fly fairy upward |
| **`Left Shift` / `Q`** | Fly fairy downward |
| **`H`** | Show / hide the bottom control dock (cinema mode) |

---

## API Reference

| Method & Path | Request Body | Response | Description |
| --- | --- | --- | --- |
| `GET /api/session` | — | JSON adult/child session hints; may set a child cookie | Returns adult authentication status and child expiry; issues a new fixed seven-day capability only when no valid child cookie exists, so a valid expiry is not extended |
| `POST /api/parent/session` | `{ "token": "..." }` | `200` adult session hint; sets an eight-hour adult cookie | Exchanges the shared manor token for an adult session; origin/size/rate guards apply |
| `DELETE /api/parent/session` | — | `200` `{ adultAuthenticated: false }`; clears the adult cookie | Logs out the browser cookie only; it does not revoke copied credentials or erase data |
| `POST /api/child/session` | Empty action | `200` child session hint; may set a child cookie | Issues a child capability if needed without extending a valid session's fixed expiry |
| `DELETE /api/child/session` | Empty action | Success/failure JSON with deletion counts and caveat | Deletes live metadata/checkpoints for the authenticated child session before clearing its cookie; failed deletion preserves the cookie for retry |
| `GET /api/manor` | — | `200` `ManorState` (incl. `revision`) | **Adult only.** Ensures tables exist, seeds defaults if empty, applies additive migrations, returns full manor state |
| `PUT /api/manor` | `ManorState` (+ optional `revision`) | `200` `{ ok, savedAt, revision }` · `400` invalid · `409` stale revision · `401`/`403`/`413` guards | **Adult only.** Replaces the manor snapshot transactionally, including full chat history; optimistic concurrency via optional `revision` |
| `POST /api/manor` | `{ "action": "reset" }` | `200` `ManorState` | **Adult only.** Overwrites database with `DEFAULT_MANOR_STATE` (bypasses revision CAS by design); late responses cannot overwrite a restored child surface |
| `POST /api/agent` | Adult goal, fairy, rooms, workflow, optional thread/resume and profile permissions | SSE events including `node_start`, `node_end`, `interrupt`, `done` or `error`; guard errors use JSON | **Adult only.** Executes a bounded LangGraph stream with checkpointed HITL. Supervisor resume re-enters the checkpoint-derived interrupt before the router model. Client `kidMode` is not child authorization; scoped Pip uses the child endpoint below. |
| `POST /api/child/agent` | Fresh: `{ goal, roomId?, image? }`; resume: `{ threadId, resume: { kind: "supervisor", reply?, selectedOption? } }` | Projected `node_start`, allowlisted supervisor `interrupt`, minimal `done`, or sanitized `error` | **Child cookie only.** Fixed default-room/graph/tool scope; pictures also require adult identity. Resume is same-session/scope and checkpoint-derived. No client workflow, history, profile, review resume, or fresh thread ID. |
| `POST /api/planning` | `{ "message": "..." }` | JSON `{ response }` or error | Accepts either valid role. Stateless selected-only model request; no room snapshot, profile, tools, checkpoint or history |
| `/api/profile` | Profile read/propose/decision/forget operations | JSON data or error | **Adult only.** Confirmed facts and pending proposals are separate |

---

## Database Schema

Defined in `lib/db/schema.ts` and mirrored in `lib/db/index.ts` (SQLite / libSQL):

| Table | Primary Key | Foreign Keys | Purpose |
| --- | --- | --- | --- |
| `manor_settings` | `id` (`'default'`) | — | Version, manor name, theme ID, exterior colors, `enable_floor_3`, serialized `fairy_json` |
| `rooms` | `id` | — | Floor, bounds JSON, visual styling, lamp intensity, sub-agent metadata, `is_custom`, `hidden`, `sort_order` |
| `room_items` | `id` | `room_id -> rooms.id` (`CASCADE`) | Placed 3D furniture type, label, local `x/y/z`, `rotation_y`, `scale`, colors, `linked_note_id` |
| `knowledge_notes` | `id` | `room_id -> rooms.id` (`CASCADE`) | Title, markdown content, `tags_json`, `pinned`, `updated_at` |
| `knowledge_resources` | `id` | `room_id -> rooms.id` (`CASCADE`) | Title, kind (`link`/`doc`/`snippet`/`book`), `url_or_ref`, summary |
| `room_tasks` | `id` | `room_id -> rooms.id` (`CASCADE`) | Title, `completed`, `priority`, `due_date` |
| `workflows` | `id` | — | Active `StateGraph` name, description, `state_fields_json`, `nodes_json`, `edges_json` |
| `chat_messages` | `id` | — | Chat, workflow results, HITL and action receipt data |
| `profile_entries` | `key` | — | Confirmed profile facts and revisions |
| `profile_proposals` | `id` | — | Pending and reviewed profile proposals |
| `profile_proposal_operations` | operation hash | — | Bounded pseudonymous assistant-proposal replay ledger |
| `child_threads` | `thread_id` | — | Scoped child thread/session ID, default room ID, scope version/fingerprint, creation, and fixed expiry only; no saved-room FK or message content |

The additive `child_threads` migration is in `drizzle/20261218054617_child_session_threads/`. Checkpoints remain in the separately configured `MANOR_CHECKPOINT_DB`; metadata and checkpoint deletion are not a cross-database transaction.

---

## Project Structure

```text
fairly-brain-manor/
├── app/
│   ├── api/
│   │   ├── agent/route.ts          # POST /api/agent (adult orchestration)
│   │   ├── child/agent/route.ts    # POST /api/child/agent (fixed scoped Pip)
│   │   ├── child/session/route.ts  # POST / DELETE child capability/deletion
│   │   ├── parent/session/route.ts # POST / DELETE adult session
│   │   ├── session/route.ts        # GET session hints/child bootstrap
│   │   ├── manor/route.ts          # GET / PUT / POST /api/manor (adult persistence)
│   │   ├── planning/route.ts       # Stateless selected-only planning
│   │   └── profile/route.ts        # Adult profile facts and proposals
│   ├── globals.css                 # Tailwind v4 theme tokens & thin scrollbars
│   ├── layout.tsx                  # Root layout, metadata, Google Fonts links
│   └── page.tsx                    # Entry page rendering <ManorApp />
├── components/
│   ├── ManorApp.tsx                # Root state container, hydration/auto-save, dock, hotkeys
│   ├── ManorViewport.tsx           # Three.js renderer lifecycle, raycasting, animation loop
│   ├── KnowledgeDrawer.tsx         # Per-room notes, resources, tasks, sub-agent prompt
│   ├── CustomizeDrawer.tsx         # Themes, room styling, Floor 3, 16-item furniture catalog
│   ├── FairyDrawer.tsx             # Voxel fairy styling & GLB export/upload
│   ├── FairyChatBox.tsx            # Chat, HITL and guided planning
│   ├── ProfileDrawer.tsx           # Confirmed facts and proposal review
│   ├── WorkflowDrawer.tsx          # Interactive StateGraph canvas & TS/Python/JSON export
│   └── MarkdownText.tsx            # Lightweight inline markdown renderer
├── docs/
│   └── review/
│       └── 20261215-2310-repository-review-v0.1.0.md
├── hooks/
│   └── use-mobile.ts               # Unused viewport breakpoint hook
├── lib/
│   ├── db/
│   │   ├── index.ts                # libSQL client, DDL init, seed, read/write helpers
│   │   ├── profile.ts              # Profile revisions and proposals
│   │   └── schema.ts               # Drizzle ORM SQLite schema (manor and profile tables)
│   ├── three/
│   │   ├── manor-builder.ts        # Procedural manor, roofs, rooms, garden, atmosphere
│   │   ├── furniture.ts            # 16 procedural furniture prop builders
│   │   ├── fairy-avatar.ts         # Voxel fairy rig, GLTFExporter, GLTFLoader
│   │   ├── geometry-helpers.ts     # Bell-cast roof, shingles, terrain, rocks, foliage, arches
│   │   └── textures.ts             # 10 seeded CanvasTextures + floor lookup
│   ├── default-data.ts             # Catalog, default rooms, Observatory, items, fairy, workflow
│   ├── langgraph-export.ts         # TypeScript, Python, and JSON StateGraph exporters
│   ├── themes.ts                   # 5 Storybook theme presets (3D scene + UI tokens)
│   ├── types.ts                    # Shared TypeScript domain contracts
│   └── utils.ts                    # Unused cn() helper
├── public/assets/aistudio/         # Reference PNGs (3.6 MB, currently unreferenced at runtime)
├── .env.example                    # Environment variable template
├── next.config.ts                  # Next.js configuration (standalone output)
├── package.json                    # Scripts and dependencies
└── tsconfig.json                   # TypeScript strict configuration
```

---

## Known Limitations

Key tracked issues documented in detail in [`docs/review/20261215-2310-repository-review-v0.1.0.md`](./docs/review/20261215-2310-repository-review-v0.1.0.md):

**Profile review:** Use the Profile drawer to propose facts, explicitly approve or reject changes, and forget a key and its proposal history. Confirmed facts and pending proposals are stored separately with revision checks. The profile API is adult-only and accepts the adult session cookie or shared bearer token; it does not provide per-user accounts, so protect multi-user deployments with an authenticating proxy. Profile data has no application-level encryption. Manor reset does not remove profile records. Forgetting removes logical database records, but SQLite WAL files, backups, or replicas can retain deleted bytes; manage those separately. Assistant-generated proposals require separate per-message permission, a configured tool, and explicit review.

**Supervisor prompt context:** `supervisor.v3` composes the child layer over `supervisor.v2`; the bounded base escapes and bounds configurable fairy identity, room/workflow labels, workflow manifest and review-reply values before placing them within data tags. Manifests beyond their character budgets are truncated, which can omit later workflow details from the supervisor's context. The current user goal remains an instruction; configured node instructions and tool outputs have separate boundaries. Escaping is not a guarantee that a model will ignore adversarial content.

**Workflow execution budget:** Each `/api/agent` stream permits at most 64 node starts across all branches and 100 LangGraph steps. The node budget counts bookend nodes and repeated visits, and is shared by parallel branches within that stream. Exhausting a budget emits a generic error rather than a completed result. Earlier work is not rolled back, and already-started parallel work may still finish. The budget resets for each new request, including a HITL resume or retry; it is not a lifetime thread, global concurrency, time or cost limit. Large imported workflows may exceed the limit. Direct users of `compileManorWorkflow` must supply their own execution limits.

**Subagent tool-call budget:** Each subagent execution allows at most two model-requested tool rounds, eight calls per round and twelve calls total, including unselected or denied tool names. A batch that exceeds a limit fails before any call in that batch executes; calls from an earlier batch are not rolled back. Further tool requests after the second round fail the run rather than being silently ignored. The caller receives a generic execution error. These are per-subagent model-request limits, not a global workflow limit or a timeout on underlying database operations; separately configured tool-type nodes are not covered.

**Workflow tool results:** Model-facing tool messages are wrapped as untrusted reference data, delimiter-escaped and capped at 8,000 characters including the wrapper; longer results are marked truncated. The versioned subagent prompt explicitly warns against following tool-result instructions. Existing review logs retain separately truncated original results and can persist in chat or checkpoints. Wrapping is defense in depth, not a guarantee against prompt injection; legacy tools still have their documented broader room access.

**Untrusted room context:** The workflow uses `room-context.v2` to escape delimiter characters in saved room summaries and model-generated findings and retain complete wrapper tags when applying size limits. This avoids simple delimiter spoofing and malformed truncation, but it is not a security boundary against prompt injection: models may still follow malicious content, other tool outputs or user-configured node instructions. Review all suggestions before approval.

**Scoped read-only VFS adapter:** `ManorReadOnlyBackend` exposes persisted room knowledge as JSON text through DeepAgents filesystem tools. Trusted server code must select exact authorized room IDs and explicitly opt in to confirmed profile facts; pending proposals are never exposed. Identifiers are encoded, paths and search patterns validated, writes denied, and projections and search results bounded (oversized scopes fail closed). File data is untrusted, not an instruction source. The application workflow offers `vfs_list`, `vfs_read`, and `vfs_search` to a subagent when explicitly named in that node’s `tools` array (for example via workflow JSON import); server code fixes their scope to that node’s room and excludes profile facts. They are read-only and not enabled in the default workflow. Other existing knowledge tools and supervisor context have their own broader access and are not confined by this VFS scope. The adapter does not authenticate callers or approve changes. A subagent can also use `profile_read` when that tool is explicitly listed in its workflow node and the user checks the per-message permission in fairy chat (or a trusted API caller passes `allowConfirmedProfile: true`). The default workflow does not enable this tool. It reads one confirmed fact by key, never pending proposals, and cannot mutate or approve profile data. Permission defaults off, resets after each message, and the UI does not grant new reads on HITL resume. Consent sends retrieved values to the configured model; tool results and model-derived content can persist in run logs, chat history and checkpoints, including across a resumed run. Forgetting a profile key does not erase those copies. The shared deployment token and stateless role sessions do not provide per-user accounts; profile permission is not a substitute for per-user authorization. To enable assistant suggestions, add `profile_propose` to a subagent node’s `tools` array (not enabled by default) and check the separate proposal permission in fairy chat for that message. The assistant may propose a set or deletion; provenance is server-attributed to the assistant, and its stated reason is not independently verified. Proposals remain pending until approved in Profile. Untrusted content can influence a model, so inspect every proposal. The permission resets after sending and is not passed by the UI on HITL resume. A stable `threadId` is required in API requests that enable proposals (the chat supplies one). A thread may create only one proposal per key; retries using the same thread ID are deduplicated, and a different proposal for that key requires a new conversation. A bounded replay ledger retains a SHA-256 hash derived from the thread and profile key plus an opaque proposal ID even after Forget, to prevent replay from recreating forgotten proposals. It holds no proposal value or reason but is pseudonymous metadata (not anonymization) and has a lifetime cap of 5,000 operations; reaching the cap blocks further assistant proposals. Forget does not remove model outputs, chat, checkpoints, backups or the replay ledger.

**SVG chat diagrams:** A fenced `svg` block, or a local `.svg` attached with the composer paperclip, renders as an inert diagram after pre-validation (at most 16,000 characters; no DOCTYPE/ENTITY or xml-stylesheet declarations, scripts, `foreignObject`, event handlers, `javascript:` or any non-`#` href/url reference; declared dimensions at most 16,384) and DOMPurify sanitization — hostile files are rejected with an inline alert before anything renders. The sanitized source is displayed inside an inert `<img>` blob and never mounted into the page. Use Download SVG or Download PNG to export it locally (PNG output is capped at 4096 pixels per side and 8,388,608 pixels total). The fence text is still chat content and reaches the model like any other message.

**Scoped Pip retention and assurance:** Child sessions and thread metadata have a fixed seven-day expiry, not a sliding renewal. Expiry cleanup is lazy and request-driven; there is no background deletion job, so an idle deployment can retain expired rows/checkpoints longer. Explicit child deletion covers live application metadata and checkpoints only and is not cross-database transactional. SQLite WAL, backups, replicas, browser localStorage/IndexedDB, logs, and AI-provider retention/deletion are separate and **NOT VERIFIED**. Clearing a cookie is not credential revocation or erasure. Failed checkpoint deletion preserves metadata for retry where possible and returns a failure rather than claiming erasure. The fixed scope, output backstop, and parental token do not prove child safety; live provider safety/privacy evaluation is **NOT RUN**.

**Child image attachments (P9):** The scoped composer accepts a drawing or photo — PNG/JPG/WebP up to 5 MB, or SVG — shown as an inline preview the child can clear before sending. `POST /api/child/agent` rejects the image unless both child and adult identities are valid. Image bytes are **never** forwarded to the model unless `MULTIMODAL_MODEL` is configured; with it unset the server uses a gentle text fallback (`CHILD_VISION_FALLBACK`) and asks the child to describe the picture. The request remains bounded by the payload-size guard. Provider retention and any checkpoint/browser copies still require the deployment controls below.

**Mermaid chat diagrams:** Fenced `mermaid` blocks retain their original source and can render on demand as an isolated, sanitized SVG image. Only a bounded subset of flowcharts is accepted (one `flowchart` or `graph` direction followed by simple node and edge statements); directives, links, custom styles, HTML, and other Mermaid diagram types remain visible as source rather than being executed. Markdown links are limited to absolute HTTP(S) URLs. After rendering, use Download SVG or Download PNG to export that sanitized diagram locally; PNG output is capped at 4096 pixels per side and 8,388,608 pixels total. Richer Mermaid syntax beyond this bounded subset remains unimplemented.

**XYFlow chat graphs:** A fenced `xyflow` block may contain JSON such as `{"nodes":[{"id":"start","label":"Start"},{"id":"end","label":"Finish"}],"edges":[{"source":"start","target":"end","label":"Next"}]}`. Use Show graph to view the graph with zoom and pan; the original JSON remains visible and is the persisted chat content. Edit graph opens a form editor for node labels (add/remove with referential integrity) and edges (add/remove/label) with a live preview and a diff review before Apply to chat; applying rewrites exactly one fence occurrence only when the draft round-trips validation and the save is healthy — a missing, stale or duplicate fence source is a no-op — and persists through the version-checked autosave, while Cancel discards the draft. Inputs are capped at 16,000 characters, 40 nodes, 80 edges and 120 characters per label. Custom components, positions, styles, links, event handlers, unknown fields, duplicate node IDs and dangling edges are rejected. Graph layout is computed locally and viewport changes are not saved. Labels are rendered as text, not HTML. Use Download SVG or Download PNG to export the rendered graph (same bounded canvas as other diagrams). This is not a full workflow builder.

**Guided goal planning:** In fairy chat, open “Guided goal planning,” enter a goal and optional timeframe, and select up to six saved room tasks or notes. “Prepare planning draft” copies bounded excerpts into an editable message; it neither sends the request nor creates an item. Clear any existing composer text first, review the entire message, and explicitly send. Changing the selection does not update an already prepared draft. Browse all saved tasks and notes in pages of 100; selected items remain listed across pages. If a selection becomes unavailable, clear it before preparing a new draft. Long excerpts are truncated.

**Reflection and follow-up:** In the same panel, select “Reflect and follow up,” enter a goal and at least one of progress or obstacles, and optionally specify a preferred check-in timeframe and select saved items. Preparing a reflection produces an editable message asking for a summary, manageable adjustment and follow-up question; it does not send automatically or schedule anything. Use “Send selected-only” to limit the model input to that reviewed message. The app does not verify model claims, create a reminder, or automatically revisit the goal; return manually and provide the needed context again.

“Send selected-only” uses a separate stateless `/api/planning` endpoint. The application sends the entire reviewed composer message and a fixed system instruction to the configured model, without other room data, profile facts, workflow, tools, checkpoint or prior conversation. Anything typed or pasted into that message is included. The normal “Send message” button instead uses the existing workflow and may send broader room data and use configured tools. Selected-only requests have no workflow HITL or task/note action buttons; ask follow-up questions in a new message, supplying any context needed again. On the adult surface, both the message and answer are saved in chat through normal autosave; the scoped child surface does not hydrate or arm adult manor saves. Either way, the message can be sent to the external provider, whose retention policies apply. The server has origin/auth/rate/size guards and does not log the content. The model can hallucinate or follow adversarial text despite the prompt; factual grounding and compliance are not guaranteed. No reminders or automatic follow-ups are scheduled.

**Fairy suggestion actions:** Task and note suggestions are previews, not commands. A user click adds the validated suggestion to its target room and records an acceptance receipt with the chat message in the same version-checked manor snapshot; repeated clicks and reloads do not reapply it while that message is retained, even if the created item is later removed. Two distinct new suggestions may have the same title. For legacy messages without receipts, an exact same-room task (title and priority) or note (title and content) is conservatively treated as already present. Actions are disabled while offline or after a save conflict. Check the manor sync indicator before leaving: a failed save leaves changes local and a reload can discard them. The existing whole-state API still accepts legacy writes without a revision; clients that omit it can bypass conflict protection. Update suggestions render a review card with the current and proposed values (task title/priority; note content) and apply only when the target resolves to exactly one live item — missing or ambiguous targets stay disabled — recording the same idempotent receipt. Only task/note create and update suggestions are supported: no arbitrary model-specified operations, no completion toggles and no scheduling.

1. **DeepAgents and rich responses:** DeepAgents execution covers subagent nodes (room-scoped backend, tool allowlists, tool budgets); the outer router, review and synthesizer nodes remain plain graph nodes, so there is no top-level DeepAgents supervisor. Richer Mermaid syntax beyond the bounded subset and action types beyond task/note create and update remain unimplemented, and every suggestion action requires review.
2. **Follow-up:** Reflection prepares an editable question; it does not schedule reminders or automatic check-ins.
3. **Persistence and concurrency:** Manor saves remain whole-state snapshots; legacy clients without revision checks can bypass conflict protection. Granular CRUD routes are deferred. Profile retention and replay-ledger limits are described above.
4. **Verification:** Local tests use mocked/scripted models, real compiled graphs, temporary databases, and Chromium. Live OpenCode behavior, hosted migration/retention, and Bun installation of the npm dependency override have not been verified; use the [proposed hosted-verification plan](./docs/change-requests/CR-001-hosted-verification-plan.md) only after owner approval. The historical review and decision records describe their original points in time and may contain superseded findings.
**Fixed in Phase 1 (commit `dd93f6a`):** `F-02` (offline auto-save wipe), `F-03` (`themeId`/`hitl`/`isIntake` persistence), `F-04` (validation/auth/rate limits), `F-10` (Floor 3 wipe, GLB persistence/validation, ID collisions, HITL duplicate bubble) — see [`docs/review/decision-ledger.md`](./docs/review/decision-ledger.md).
