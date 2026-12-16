import type { Config } from 'drizzle-kit';

/**
 * Versioned schema migrations (F-09).
 *
 * `npx drizzle-kit generate` diffs `lib/db/schema.ts` against
 * `drizzle/meta` and emits SQL into `drizzle/`. Runtime applies the folder
 * once per database via `migrate()` in `lib/db/index.ts` (idempotent —
 * generated DDL uses IF NOT EXISTS for legacy-baseline safety).
 */
export default {
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.DATABASE_URL?.trim() || 'file:./data/manor.db',
  },
  verbose: true,
} satisfies Config;
