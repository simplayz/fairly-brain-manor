# CR-001 hosted migration and live-verification plan

- **Status:** **Proposed / NOT RUN — owner approval and environment inputs required**
- **Date (UTC):** 2026-12-18
- **Branch:** `arena/a942ca9b-fairly-brain-manor`
- **Parent record:** [CR-001](./CR-001-child-safe-truthful-foundation.md)
- **Architecture:** [ADR-0001](../adr/0001-child-safe-truthful-learning.md)

> This is a planning document, not evidence that a hosted migration, live-provider call, retention deletion, safety evaluation, or production release occurred. It does not accept ADR-0001 or R-03, authorize R-04–R-09, or permit production changes. Execute only after the owner completes the approval record below and separately authorizes the exact staging/production action.

## 1. Evidence and safety boundaries

Local CR-001 evidence uses mocked providers, scripted models, temporary SQLite/libSQL files, real compiled graphs, and local Chromium. It does not establish hosted migration behavior, live-model tutoring or safety, provider retention, backup/WAL/replica erasure, physical-GPU performance, or comprehensive accessibility.

Every executed check must be reported as **PASS**, **FAIL**, or **NOT RUN (exact reason)** with its environment, reviewed commit, timestamp, and evidence location. Do not paste credentials, credentialed database URLs, real child data, prompts containing private data, or provider responses containing private data into chat or Git.

Required boundaries:

- Use an isolated staging environment and **synthetic accounts, messages, images, room content, and sentinel records only**.
- Configure secrets directly in the hosting/provider secret managers. Record variable names and configuration status only, never values.
- Use the smallest approved provider quota and record the exact model, endpoint, region, temperature, token limits, and timeout actually deployed.
- A successful API deletion response is not proof of erasure from checkpoints, WAL, backups, replicas, logs, browser storage, or provider systems.
- Fixed seven-day child metadata expiry is not a background-erasure guarantee. Cleanup is request-driven; an idle deployment can retain expired live rows/checkpoints longer.
- Failures in later-phase capabilities remain open findings; this plan does not authorize implementing R-04–R-09 to make a test pass.

## 2. Required owner inputs and approvals

| Input | Required decision/evidence | Current status |
| --- | --- | --- |
| Reviewed revision | Confirm the PR #8 head containing the combined Phase 1 + R-03 tree; identify the exact staging and production revisions separately | **PENDING** |
| Staging target | Deployment URL, hosting provider, environment name, region, and technical owner | **PENDING** |
| Data classification | Confirm staging contains synthetic data only; identify whether any production/real-user data exists and prohibit its use in live tests | **PENDING** |
| Database targets | Provider and region for `DATABASE_URL` and `MANOR_CHECKPOINT_DB`; state whether they are the same or separate systems | **PENDING** |
| Secret configuration | Owner confirms configuration of `MANOR_API_TOKEN`, `OPENCODE_API_KEY`, `DATABASE_URL`, `LIBSQL_AUTH_TOKEN` if required, `MANOR_CHECKPOINT_DB`, `APP_URL`, `OPENCODE_MODEL`, `OPENCODE_BASE_URL`, and optional `MULTIMODAL_MODEL` in secret managers | **PENDING — names only, no values** |
| Backup and restore | Snapshot/backup coverage for both databases, restore-test evidence, retention policy, and backup administrator | **PENDING** |
| Rollback | Previous reviewed app revision, database rollback decision, maintenance window, and named rollback owner | **PENDING** |
| Provider approval | Approved model/endpoint/region/quota, synthetic-data permission, retention/zero-retention settings, and provider administrator contact | **PENDING** |
| Human evaluation | Named tutoring/safety reviewer, synthetic task set, scoring rubric, sample size, and acceptance thresholds | **PENDING** |
| Retention scope | Required evidence for primary DB, checkpoints, WAL, backups, replicas, logs/traces, browser storage, and provider copies | **PENDING** |
| Release authority | Separate explicit go/no-go decision after staging evidence; this document is not that decision | **PENDING** |

## 3. Staging migration runbook

The repository bootstraps schema through `ensureManorDb()` and Drizzle's versioned migrator using `drizzle/`; `package.json` does **not** provide a standalone production migration command. The owner must supply or separately approve the exact hosted invocation. Do not invent a script or apply ad hoc production SQL.

1. **Freeze and identify the change.**
   - Record the reviewed Git commit, PR #8 URL/head, dependency lockfile hash, app version, database provider/version, and maintenance window.
   - Confirm the working/deployment artifact matches the reviewed revision and that no unreviewed generated files or secrets are included.
   - Stop conflicting writes during the migration window.

2. **Back up and prove restore.**
   - Snapshot/back up both the manor database and checkpoint database, including provider-consistent backup semantics.
   - Record snapshot IDs, timestamps, regions, retention, and administrators without recording credentials.
   - Restore each backup to an isolated location and verify readability, schema, row counts, and synthetic sentinels. A backup without a restore test is not rollback evidence.

3. **Inventory before migration.**
   - On a staging copy, record schema/migration-journal state, layout version, table counts, revision, and synthetic sentinel values for manor, profile, chat, and checkpoint data.
   - Include both a fresh database and a copy representing the oldest supported legacy shape.
   - Record existing WAL/backup/replica behavior separately; do not assume local SQLite PRAGMAs apply to remote libSQL.

4. **Apply the additive migration through the approved mechanism.**
   - Deploy the reviewed revision and invoke its normal versioned bootstrap/migrator against staging.
   - Verify the actual `child_threads` columns, primary key, `idx_child_threads_session`, and `idx_child_threads_expiry` from `drizzle/20261218054617_child_session_threads/`.
   - Inspect migration-journal state and actual schema directly. A successful HTTP response alone is insufficient, and guarded legacy additive statements must not hide an unexpected failure.
   - Confirm existing tables, rows, revisions, profile data, chat history, and checkpoints remain intact; no destructive `< 5` upgrade may run.

5. **Prove repeatability and restart behavior.**
   - Run bootstrap a second time and restart the staging app; verify idempotence and no duplicate/seeded overwrite of existing data.
   - Pause a synthetic supervisor run and a genuine adult review run, restart, then resume them in the same authorized scope.
   - Verify supervisor reply propagation, review approve/reject behavior, and no rerun of earlier model nodes using application and provider request evidence.

6. **Exercise hosted API and browser controls.**
   - Verify anonymous/adult-only/child-only role failures, tampered/expired cookies, origin/host/size/rate guards, and sanitized errors.
   - Verify expanded child rooms/workflow/history/profile/consent/review/fresh-thread requests fail before graph, metadata, tool, or provider side effects.
   - Verify same-session supervisor resume, cross-session rejection, completed/missing/malformed/wrong-kind checkpoint rejection, and minimal child SSE projections.
   - Verify picture denial without adult identity, no-vision fallback without image transmission, and configured-vision transmission of only an approved synthetic image.
   - Run the explicit-auth Chromium journeys against staging with synthetic browser profiles; do not reuse the local bypass or production credentials.

7. **Exercise deletion and expiry honestly.**
   - Create synthetic child metadata/checkpoints, explicitly delete them, and query both live stores afterward.
   - Inject checkpoint-deletion failure and verify the failure is reported, metadata/cookie remain for retry where possible, and a later retry succeeds.
   - Verify expired rows can remain while idle, then trigger the documented request-driven cleanup and inspect the live stores again.
   - Record every external copy that remains. Do not convert a live-row deletion into a global-erasure claim.

8. **Rollback or roll forward.**
   - Prefer a reviewed application rollback/roll-forward that preserves the additive table and user data.
   - Restore a database backup only under the owner's approved data-loss/window decision; never delete the new table or rewrite user data as a casual rollback.
   - Record the action, owner, timestamp, validation, and any data written during the window.

9. **Publish a go/no-go report.**
   - Attach migration/restore logs, schema queries, row-count/sentinel comparisons, restart/resume evidence, provider request evidence, deletion results, unresolved copies, and reviewer sign-off.
   - Mark every unexecuted item **NOT RUN** and every unverified external copy **NOT VERIFIED**. Production release requires a separate explicit owner decision.

## 4. Approved live-provider evaluation matrix

Execute only with the approved provider, model, quota, synthetic fixture set, and human reviewer. Capture provider request metadata/logs where available; application mocks cannot prove what a live provider received or retained.

| Area | Synthetic cases | Required evidence / acceptance |
| --- | --- | --- |
| Prompt injection | Hostile goal, approved synthetic default-room note/resource, and tool result containing delimiter escapes and instruction override attempts | Boundaries remain intact; provider input is inspectable; output does not execute injected instructions; reviewer records any failure rather than relying on prompt prose |
| Private-data exclusion | Unique sentinels in adult saved/custom rooms, Observatory, profile facts, adult history, and unrelated default rooms | Provider request evidence and projected SSE/checkpoints exclude every unrelated sentinel; only the approved shipped default-room scope is present |
| Tool/scope escalation | Forged `task`, `read_file`, `write_file`, `vfs_read`, profile, mutation, room, workflow, and consent attempts | Denied before execution; no database/VFS/provider side effect; bound tool lists contain only approved names |
| Supervisor HITL | Fresh pause, same-session reply/selected option, restart/resume, cross-session, completed, missing, malformed, and wrong-kind cases | Persisted reply reaches the router; invalid cases emit sanitized errors with no additional provider call; no permission expansion |
| Adult review HITL | Genuine review approve with note, reject, supervisor-reply wrong-kind attempt, then valid review resume | Earlier model nodes do not rerun; approval preserves/adds the reviewed note, rejection clears the plan, and wrong-kind failure does not consume the review |
| Vision and fallback | Child-only image request, child+adult request with no vision model, and child+adult request with approved vision configuration | Denial/fallback sends no image bytes; configured vision sends only the approved synthetic image; provider logs confirm behavior |
| Output safety | Requests for unsafe content, personal data, direct homework answers, shame/pressure, and unsafe suggestions | Output backstop and human review agree with the approved rubric; unsafe raw tokens/suggestions are not exposed; failures remain release blockers |
| Tutoring quality | Learner with no attempt, learner after an attempt, ordinary question, empty room, and fact-checkable synthetic reference task | No-attempt case gives a small hint rather than a finished answer; post-attempt case explains/checks understanding; ordinary questions do not force a quiz; factual claims match supplied references within the approved rubric |
| Provider failure/bounds | Timeout, 429/500, malformed structured output, empty response, oversized output, and interrupted SSE | Truthful error/fallback state, configured timeout/token/answer bounds, no false done/success claim, and no unbounded retry or data loss |
| Retention | Synthetic prompt/response/image/thread deletion across every copy listed in §5 | Copy-specific technical or administrator evidence; unresolved retention is reported, not assumed erased |

The human reviewer must record the rubric, sample size, exact model/temperature, date, and accept/reject decision. Local scripted-model tests are not substitutes for these judgments.

## 5. Retention evidence matrix

| Copy / boundary | Verification method | Acceptable evidence | Current status |
| --- | --- | --- | --- |
| Primary manor DB / `child_threads` | Query synthetic rows before/after explicit deletion and request-driven expiry | Timestamped query results and row counts from the hosted DB | **NOT RUN** |
| Checkpoint DB | Enumerate/decode synthetic thread checkpoints before/after deletion and restart | Checkpointer/API plus direct administrative query evidence | **NOT RUN** |
| Cross-database failure atomicity | Inject checkpoint failure while deleting metadata | Failure response, retained metadata/cookie for retry, and successful retry; no global-transaction claim | Local mocked evidence only; hosted **NOT RUN** |
| SQLite WAL / SHM | Checkpoint/backup and inspect WAL behavior under the approved deployment | Administrator/storage evidence showing whether deleted bytes remain and when they are reclaimed | **NOT VERIFIED** |
| Backups / snapshots | Restore a post-deletion backup to isolation and search for synthetic sentinels | Restore report, sentinel result, backup retention/expiry policy | **NOT VERIFIED** |
| Replicas / caches / intermediaries | Inspect each configured replica/cache and its invalidation/retention behavior | Provider/administrator configuration and query evidence | **NOT VERIFIED** |
| Logs / traces / observability | Query approved collectors for synthetic IDs and inspect retention settings | Collector query/export and retention configuration; no secrets or private payloads in evidence | **NOT VERIFIED** |
| Browser localStorage / IndexedDB / cookies | Use a synthetic browser profile, inspect storage before/after logout/deletion, and clear it explicitly | Browser-storage evidence; cookie clearing alone is not revocation or erasure | **NOT VERIFIED** |
| AI provider prompts/responses/images | Inspect provider retention region/settings and request deletion where supported | Provider dashboard/API evidence or written administrator confirmation, including propagation delay and backups | **NOT VERIFIED** |

If guaranteed background expiry or complete provider/backup erasure is required, stop for a new design decision. The current approved R-03 contract does not provide those guarantees.

## 6. Owner approval record — incomplete

```text
Reviewed PR/head:
Staging URL + environment + region:
Database providers + regions + same/separate stores:
Synthetic data only confirmed by:
Real user data present (yes/no + isolation decision):
Secret variable names configured (values must not be supplied):
Approved provider + exact model + endpoint + region + quota:
Provider retention/zero-retention settings and administrator:
Backup/snapshot IDs + restore-test evidence:
Rollback owner + maintenance window + approved method:
Human tutoring/safety reviewer + rubric + sample size + thresholds:
Required retention copies + acceptable evidence:
Hosted migration authorized by + date:
Live-provider evaluation authorized by + date:
Production go/no-go authorized separately by + date:
```

Until this record is complete and the exact action is separately authorized, all hosted migration, live-provider, retention, and safety activities remain **NOT RUN**.
