import fs from 'node:fs';
import path from 'node:path';
import { createClient, Client } from '@libsql/client';
import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  getCheckpointId,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
} from '@langchain/langgraph-checkpoint';
import type { RunnableConfig } from '@langchain/core/runnables';

/**
 * libSQL-backed LangGraph checkpointer (F-01).
 *
 * The reviewed suggestion offered `@langchain/langgraph-checkpoint-sqlite`
 * "or a thin libSQL `BaseCheckpointSaver`". The official SQLite saver depends
 * on `better-sqlite3`, a native module that cannot build in this environment
 * (nodejs.org header downloads are blocked), while the repository already
 * ships `@libsql/client` for `data/manor.db` — so this adapter persists the
 * same checkpoint tables through libSQL instead. Decision: D-014.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS checkpoints (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  parent_checkpoint_id TEXT,
  checkpoint TEXT NOT NULL,
  checkpoint_type TEXT NOT NULL,
  metadata TEXT NOT NULL,
  metadata_type TEXT NOT NULL,
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);
CREATE TABLE IF NOT EXISTS checkpoint_writes (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_path TEXT NOT NULL DEFAULT '',
  idx INTEGER NOT NULL,
  channel TEXT NOT NULL,
  value TEXT NOT NULL,
  value_type TEXT NOT NULL,
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);`;

function requireThreadId(config: RunnableConfig): string {
  const threadId = config.configurable?.thread_id;
  if (typeof threadId !== 'string' || threadId.length === 0) {
    throw new Error(
      'Failed to use checkpointer: missing "thread_id" in config.configurable.',
    );
  }
  return threadId;
}

export class LibSqlCheckpointer extends BaseCheckpointSaver {
  private readonly client: Client;
  private schemaReady: Promise<void> | null = null;

  constructor(client: Client) {
    super();
    this.client = client;
  }

  private ensureSchema(): Promise<void> {
    this.schemaReady ??= (async () => {
      await this.client.executeMultiple(SCHEMA);
    })();
    return this.schemaReady;
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    await this.ensureSchema();
    const threadId = requireThreadId(config);
    const checkpointNs = config.configurable?.checkpoint_ns ?? '';
    const checkpointId = getCheckpointId(config);

    const row = checkpointId
      ? (
          await this.client.execute({
            sql: `SELECT * FROM checkpoints
                  WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?`,
            args: [threadId, checkpointNs, checkpointId],
          })
        ).rows[0]
      : (
          await this.client.execute({
            sql: `SELECT * FROM checkpoints
                  WHERE thread_id = ? AND checkpoint_ns = ?
                  ORDER BY checkpoint_id DESC LIMIT 1`,
            args: [threadId, checkpointNs],
          })
        ).rows[0];

    if (!row) return undefined;

    const checkpoint = (await this.serde.loadsTyped(
      String(row.checkpoint_type),
      Buffer.from(String(row.checkpoint), 'base64'),
    )) as Checkpoint;
    const metadata = (await this.serde.loadsTyped(
      String(row.metadata_type),
      Buffer.from(String(row.metadata), 'base64'),
    )) as CheckpointMetadata;

    const writes = await this.client.execute({
      sql: `SELECT task_id, task_path, channel, value, value_type FROM checkpoint_writes
            WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
            ORDER BY task_path ASC, task_id ASC, idx ASC`,
      args: [threadId, checkpointNs, String(row.checkpoint_id)],
    });
    const pendingWrites = await Promise.all(
      writes.rows.map(async (w) => [
        String(w.task_id),
        String(w.channel),
        await this.serde.loadsTyped(
          String(w.value_type),
          Buffer.from(String(w.value), 'base64'),
        ),
      ]),
    );

    const tuple: CheckpointTuple = {
      config: {
        configurable: {
          thread_id: threadId,
          checkpoint_ns: checkpointNs,
          checkpoint_id: String(row.checkpoint_id),
        },
      },
      checkpoint,
      metadata,
      pendingWrites: pendingWrites as CheckpointTuple['pendingWrites'],
    };
    if (row.parent_checkpoint_id) {
      tuple.parentConfig = {
        configurable: {
          thread_id: threadId,
          checkpoint_ns: checkpointNs,
          checkpoint_id: String(row.parent_checkpoint_id),
        },
      };
    }
    return tuple;
  }

  async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions,
  ): AsyncGenerator<CheckpointTuple> {
    await this.ensureSchema();
    const threadId = requireThreadId(config);
    const checkpointNs = config.configurable?.checkpoint_ns ?? '';
    const clauses = ['thread_id = ?', 'checkpoint_ns = ?'];
    const args: (string | number)[] = [threadId, checkpointNs];
    if (options?.before?.configurable?.checkpoint_id) {
      clauses.push('checkpoint_id < ?');
      args.push(options.before.configurable.checkpoint_id);
    }
    const limit = options?.limit ?? 10;
    const rows = (
      await this.client.execute({
        sql: `SELECT checkpoint_id FROM checkpoints
              WHERE ${clauses.join(' AND ')}
              ORDER BY checkpoint_id DESC LIMIT ?`,
        args: [...args, limit],
      })
    ).rows;
    for (const row of rows) {
      const tuple = await this.getTuple({
        configurable: {
          thread_id: threadId,
          checkpoint_ns: checkpointNs,
          checkpoint_id: String(row.checkpoint_id),
        },
      });
      if (tuple) yield tuple;
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions,
  ): Promise<RunnableConfig> {
    await this.ensureSchema();
    const threadId = requireThreadId(config);
    const checkpointNs = config.configurable?.checkpoint_ns ?? '';
    const parentId = config.configurable?.checkpoint_id;

    const [cpType, cpBytes] = await this.serde.dumpsTyped(checkpoint);
    const [mdType, mdBytes] = await this.serde.dumpsTyped(metadata);

    await this.client.execute({
      sql: `INSERT OR REPLACE INTO checkpoints
            (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id,
             checkpoint, checkpoint_type, metadata, metadata_type)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        threadId,
        checkpointNs,
        checkpoint.id,
        parentId ?? null,
        Buffer.from(cpBytes).toString('base64'),
        cpType,
        Buffer.from(mdBytes).toString('base64'),
        mdType,
      ],
    });

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: checkpointNs,
        checkpoint_id: checkpoint.id,
      },
    };
  }

  async putWrites(
    config: RunnableConfig,
    writes: readonly [string, unknown][],
    taskId: string,
    taskPath?: string,
  ): Promise<void> {
    await this.ensureSchema();
    const threadId = requireThreadId(config);
    const checkpointNs = config.configurable?.checkpoint_ns ?? '';
    const checkpointId = config.configurable?.checkpoint_id;
    if (checkpointId === undefined) {
      throw new Error(
        'Failed to putWrites: missing "checkpoint_id" in config.configurable.',
      );
    }

    for (const [position, [channel, value]] of writes.entries()) {
      const idx = WRITES_IDX_MAP[channel] ?? position;
      const [valueType, valueBytes] = await this.serde.dumpsTyped(value);
      const args = [
        threadId,
        checkpointNs,
        checkpointId,
        taskId,
        taskPath ?? '',
        idx,
        channel,
        Buffer.from(valueBytes).toString('base64'),
        valueType,
      ];
      // Positive indices are idempotent (first write wins); special negative
      // indices (errors/resumes) replace prior rows — mirrors MemorySaver.
      if (idx >= 0) {
        await this.client.execute({
          sql: `INSERT OR IGNORE INTO checkpoint_writes
                (thread_id, checkpoint_ns, checkpoint_id, task_id, task_path,
                 idx, channel, value, value_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args,
        });
      } else {
        await this.client.execute({
          sql: `INSERT OR REPLACE INTO checkpoint_writes
                (thread_id, checkpoint_ns, checkpoint_id, task_id, task_path,
                 idx, channel, value, value_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args,
        });
      }
    }
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.ensureSchema();
    await this.client.execute({
      sql: 'DELETE FROM checkpoint_writes WHERE thread_id = ?',
      args: [threadId],
    });
    await this.client.execute({
      sql: 'DELETE FROM checkpoints WHERE thread_id = ?',
      args: [threadId],
    });
  }
}

let sharedClient: Client | null = null;

/** File-backed libSQL client for checkpoints (own file: separate from manor.db). */
export function getCheckpointClient(): Client {
  if (!sharedClient) {
    const url = process.env.MANOR_CHECKPOINT_DB ?? 'file:data/langgraph.db';
    if (url.startsWith('file:') && !url.startsWith('file::memory:')) {
      const filePath = url.slice('file:'.length);
      if (filePath && filePath !== ':memory:') {
        fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
      }
    }
    sharedClient = createClient({ url });
  }
  return sharedClient;
}

/** Shared process-wide checkpointer bound to MANOR_CHECKPOINT_DB. */
export function getManorCheckpointer(): LibSqlCheckpointer {
  return new LibSqlCheckpointer(getCheckpointClient());
}

/** Test hook: drop the memoized client (does not close existing handles). */
export function resetCheckpointClientForTests(): void {
  sharedClient = null;
}
