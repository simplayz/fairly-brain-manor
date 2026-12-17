import { inArray } from 'drizzle-orm';
import type { BackendProtocolV2, FileInfo, GrepMatch, ReadRawResult } from 'deepagents';
import { ensureManorDb } from '@/lib/db';
import { readConfirmedProfile } from '@/lib/db/profile';
import { knowledgeNotes, knowledgeResources, rooms, roomTasks } from '@/lib/db/schema';
import { withSpan } from '@/lib/observability/tracing';

/** A scoped, read-only projection; no filesystem paths are ever touched. */
export interface ManorVfsScope {
  /** Exact persisted room IDs the caller is authorized to read. Empty means none. */
  roomIds: readonly string[];
  /** Profile access must be explicitly enabled by the caller. */
  includeProfile?: boolean;
}
interface VirtualFile { path: string; content: string; updatedAt: string }
const MAX_FILES = 1000;
const MAX_CONTENT = 12_000;
const MAX_READ_LINES = 500;
const MAX_MATCHES = 100;
const DENIED = 'This VFS is read-only; changes require explicit user approval.';
const INVALID = 'Invalid VFS path.';

/** Encode identifiers as opaque path components, including hostile IDs such as ../. */
export function vfsId(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

function validPath(path: string): boolean {
  if (path.length > 512 || !path.startsWith('/') || path.includes('//') || !/^\/[A-Za-z0-9_./-]*$/.test(path)) return false;
  return !path.split('/').some((part) => part === '.' || part === '..');
}
function dirPath(path: string): string { return path === '/' ? '/' : `${path.replace(/\/$/, '')}/`; }
function info(file: VirtualFile): FileInfo {
  return { path: file.path, size: Buffer.byteLength(file.content), modified_at: file.updatedAt };
}
function json(data: Record<string, unknown>): string {
  const truncatedFields: string[] = [];
  const bounded = Object.fromEntries(Object.entries(data).map(([key, value]) => {
    if (typeof value === 'string' && value.length > MAX_CONTENT) {
      truncatedFields.push(key);
      return [key, value.slice(0, MAX_CONTENT)];
    }
    return [key, value];
  }));
  return JSON.stringify({ ...bounded, ...(truncatedFields.length ? { truncated_fields: truncatedFields } : {}) }, null, 2);
}

/** Limited glob grammar: literals, ?, *, and **. Dynamic programming avoids regex backtracking. */
function validGlob(pattern: string): boolean {
  return pattern.length > 0 && pattern.length <= 128 && (pattern.match(/[?*]/g)?.length ?? 0) <= 12 && /^[A-Za-z0-9_./?*-]+$/.test(pattern) && !pattern.split('/').some((part) => part === '..' || part === '.');
}
function globMatches(pattern: string, value: string): boolean {
  const memo = new Map<string, boolean>();
  const match = (p: number, v: number): boolean => {
    const key = `${p}:${v}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let result: boolean;
    if (p === pattern.length) result = v === value.length;
    else if (pattern[p] === '*') {
      const deep = pattern[p + 1] === '*';
      const next = p + (deep ? 2 : 1);
      result = match(next, v) || (deep && pattern[next] === '/' && match(next + 1, v)) ||
        (v < value.length && (deep || value[v] !== '/') && match(p, v + 1));
    } else if (pattern[p] === '?') result = v < value.length && value[v] !== '/' && match(p + 1, v + 1);
    else result = v < value.length && pattern[p] === value[v] && match(p + 1, v + 1);
    memo.set(key, result);
    return result;
  };
  return match(0, 0);
}

/**
 * Confirmed data only. Files contain untrusted JSON, never system instructions.
 * Scope must be chosen by trusted server code, not by model-generated arguments.
 */
export class ManorReadOnlyBackend implements BackendProtocolV2 {
  readonly supportsGrepIgnoreCase = true;
  private readonly roomIds: string[];
  private readonly includeProfile: boolean;

  constructor(scope: ManorVfsScope) {
    if (!Array.isArray(scope.roomIds) || scope.roomIds.length > 200 || scope.roomIds.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 80)) {
      throw new Error('Invalid VFS scope.');
    }
    this.roomIds = [...new Set(scope.roomIds)];
    this.includeProfile = scope.includeProfile === true;
  }

  private async files(): Promise<VirtualFile[]> {
    const db = await ensureManorDb();
    const ids = this.roomIds;
    const [roomRows, notes, resources, tasks, profile] = await Promise.all([
      ids.length ? db.select().from(rooms).where(inArray(rooms.id, ids)).limit(MAX_FILES + 1) : [],
      ids.length ? db.select().from(knowledgeNotes).where(inArray(knowledgeNotes.roomId, ids)).limit(MAX_FILES + 1) : [],
      ids.length ? db.select().from(knowledgeResources).where(inArray(knowledgeResources.roomId, ids)).limit(MAX_FILES + 1) : [],
      ids.length ? db.select().from(roomTasks).where(inArray(roomTasks.roomId, ids)).limit(MAX_FILES + 1) : [],
      this.includeProfile ? readConfirmedProfile() : [],
    ]);
    // Never silently discard data if the scope exceeds the bounded projection.
    if (roomRows.length + notes.length + resources.length + tasks.length + profile.length > MAX_FILES) throw new Error('VFS scope exceeds file limit.');
    const result: VirtualFile[] = [];
    for (const room of roomRows) result.push({ path: `/rooms/${vfsId(room.id)}/room.json`, updatedAt: room.updatedAt, content: json({ id: room.id, name: room.name, floor: room.floor, description: room.description, hidden: room.hidden === 1 }) });
    for (const note of notes) result.push({ path: `/rooms/${vfsId(note.roomId)}/notes/${vfsId(note.id)}.json`, updatedAt: note.updatedAt, content: json({ id: note.id, title: note.title, content: note.content, tags: note.tagsJson, pinned: note.pinned === 1 }) });
    for (const resource of resources) result.push({ path: `/rooms/${vfsId(resource.roomId)}/resources/${vfsId(resource.id)}.json`, updatedAt: resource.updatedAt, content: json({ id: resource.id, title: resource.title, kind: resource.kind, reference: resource.urlOrRef, summary: resource.summary }) });
    for (const task of tasks) result.push({ path: `/rooms/${vfsId(task.roomId)}/tasks/${vfsId(task.id)}.json`, updatedAt: task.updatedAt, content: json({ id: task.id, title: task.title, priority: task.priority, completed: task.completed === 1, dueDate: task.dueDate }) });
    for (const entry of profile) result.push({ path: `/profile/${vfsId(entry.key)}.json`, updatedAt: entry.updatedAt, content: json({ key: entry.key, value: entry.value ?? '', revision: entry.revision }) });
    if (result.some((file) => !validPath(file.path))) throw new Error('VFS identifiers exceed path limits.');
    return result.sort((a, b) => a.path.localeCompare(b.path));
  }

  async ls(path: string): Promise<Awaited<ReturnType<BackendProtocolV2['ls']>>> {
    if (!validPath(path)) return { error: INVALID };
    try {
      return await withSpan('vfs.list', async () => {
        const prefix = dirPath(path);
        const files = await this.files();
        if (path !== '/' && !files.some((file) => file.path.startsWith(prefix))) return { error: 'VFS directory not found.' };
        const entries = new Map<string, FileInfo>();
        for (const file of files) {
          if (!file.path.startsWith(prefix)) continue;
          const rest = file.path.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash >= 0) { const child = `${prefix}${rest.slice(0, slash + 1)}`; entries.set(child, { path: child, is_dir: true }); }
          else entries.set(file.path, info(file));
        }
        return { files: [...entries.values()].sort((a, b) => a.path.localeCompare(b.path)) };
      });
    } catch { return { error: 'VFS is unavailable or scope exceeds its file limit.' }; }
  }

  async readRaw(path: string): Promise<ReadRawResult> {
    if (!validPath(path) || path.endsWith('/')) return { error: INVALID };
    try {
      return await withSpan('vfs.read', async () => {
        const file = (await this.files()).find((entry) => entry.path === path);
        if (!file) return { error: 'VFS file not found.' };
        return { data: { content: file.content, mimeType: 'text/plain', created_at: file.updatedAt, modified_at: file.updatedAt } };
      });
    } catch { return { error: 'VFS is unavailable or scope exceeds its file limit.' }; }
  }

  async read(path: string, offset = 0, limit = MAX_READ_LINES): Promise<Awaited<ReturnType<BackendProtocolV2['read']>>> {
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1) return { error: 'Invalid read pagination.' };
    const result = await this.readRaw(path);
    if (!result.data || typeof result.data.content !== 'string') return { error: result.error ?? 'VFS file not found.' };
    const lines = result.data.content.split('\n');
    const selected = lines.slice(offset, offset + Math.min(limit, MAX_READ_LINES));
    return { content: selected.join('\n'), mimeType: 'text/plain', totalLines: lines.length, startLine: offset + 1, endLine: offset + selected.length, ...(offset + selected.length < lines.length ? { nextOffset: offset + selected.length } : {}) };
  }

  async glob(pattern: string, path = '/'): Promise<Awaited<ReturnType<BackendProtocolV2['glob']>>> {
    if (!validPath(path) || !validGlob(pattern)) return { error: 'Invalid VFS glob.' };
    try {
      return await withSpan('vfs.glob', async () => {
        const prefix = dirPath(path);
        const files = (await this.files()).filter((entry) => entry.path.startsWith(prefix) && globMatches(pattern.replace(/^\//, ''), entry.path.slice(prefix.length))).map(info);
        return { files };
      });
    } catch { return { error: 'VFS is unavailable or scope exceeds its file limit.' }; }
  }

  async grep(pattern: string, path: string | null = '/', glob?: string | null, maxCount?: number | null, options?: { ignoreCase?: boolean }): Promise<Awaited<ReturnType<BackendProtocolV2['grep']>>> {
    if (!pattern || pattern.length > 500 || !validPath(path ?? '/') || (glob && !validGlob(glob)) || (maxCount != null && (!Number.isInteger(maxCount) || maxCount < 1))) return { error: 'Invalid VFS search.' };
    try {
      return await withSpan('vfs.grep', async () => {
        const prefix = dirPath(path ?? '/');
        const cap = Math.min(maxCount ?? MAX_MATCHES, MAX_MATCHES);
        const needle = options?.ignoreCase ? pattern.toLowerCase() : pattern;
        const matches: GrepMatch[] = [];
        for (const file of await this.files()) {
          if (!file.path.startsWith(prefix) && file.path !== path) continue;
          const relative = file.path === path ? file.path.split('/').at(-1) ?? '' : file.path.slice(prefix.length);
          if (glob && !globMatches(glob, relative) && !globMatches(glob, relative.split('/').at(-1) ?? '')) continue;
          const lines = file.content.split('\n');
          for (let line = 0; line < lines.length; line++) {
            const haystack = options?.ignoreCase ? lines[line].toLowerCase() : lines[line];
            if (!haystack.includes(needle)) continue;
            if (matches.length === cap) return { matches, truncated: true };
            matches.push({ path: file.path, line: line + 1, text: lines[line].slice(0, 400) });
          }
        }
        return { matches };
      });
    } catch { return { error: 'VFS is unavailable or scope exceeds its file limit.' }; }
  }

  write(_path: string, _content: string) { return { error: DENIED }; }
  edit(_path: string, _old: string, _replacement: string) { return { error: DENIED }; }
  delete(_path: string) { return { error: DENIED }; }
}
