export const CHILD_PRIVACY_NOTICE =
  'Pip sends your message to the configured AI provider. An approved picture is sent only when a vision model is configured; otherwise Pip asks you to describe it. Pip uses shipped default room content only, not saved manor notes, profile facts, custom rooms, or shared manor chat history. Child thread metadata has a fixed seven-day expiry. Checkpoint cleanup is attempted when child requests run, not in the background; without a later request, or in SQLite WAL, backups, replicas, browser storage, or provider systems, data may remain longer.';

export const CHILD_DELETION_CAVEAT =
  'Live app metadata and checkpoints only; SQLite WAL, backups, replicas, browser storage, and provider copies may remain.';

export const PARENT_TOKEN_EXPLANATION =
  'Enter the existing manor API token. The server verifies it and issues an adult session cookie for grown-up tools and approved picture sharing. This is not a guarantee that Pip is child-safe.';
