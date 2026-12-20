'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Link2,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  KnowledgeNote,
  KnowledgeResource,
  ManorRoom,
  RoomTask,
} from '@/lib/types';
import { MarkdownText } from './MarkdownText';
import { createUUID } from '@/lib/application/uuid';

interface KnowledgeDrawerProps {
  rooms: ManorRoom[];
  activeRoomId: string;
  onSelectRoom: (roomId: string) => void;
  /** Omitted on the child surface: viewing shipped content is read-only. */
  onUpdateRoom?: (roomId: string, updater: (room: ManorRoom) => ManorRoom) => void;
  onClose: () => void;
  kidMode?: boolean;
  parentAccessOpen?: boolean;
  onRequestParentalApproval?: (onApprove: () => void) => void;
  onExternalLink?: (href: string) => void;
}

type VaultTab = 'notes' | 'resources' | 'tasks' | 'agent';

export function KnowledgeDrawer({
  rooms,
  activeRoomId,
  onSelectRoom,
  onUpdateRoom,
  onClose,
  kidMode = true,
  parentAccessOpen = false,
  onRequestParentalApproval,
  onExternalLink,
}: KnowledgeDrawerProps) {
  const [tab, setTab] = useState<VaultTab>('notes');
  const [search, setSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  useEffect(() => {
    if (kidMode && !parentAccessOpen && tab === 'agent') setTab('notes');
  }, [kidMode, parentAccessOpen, tab]);

  // Add resource state
  const [resTitle, setResTitle] = useState('');
  const [resKind, setResKind] = useState<KnowledgeResource['kind']>('link');
  const [resUrl, setResUrl] = useState('');
  const [resSummary, setResSummary] = useState('');

  // Add task state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<RoomTask['priority']>('medium');
  const [taskDue, setTaskDue] = useState('');

  const room = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) ?? rooms[0],
    [rooms, activeRoomId],
  );

  if (!room) return null;

  const q = search.trim().toLowerCase();
  const filteredNotes = room.notes
    .filter(
      (n) =>
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const handleAddNote = () => {
    if (!canEdit) return;
    const newNote: KnowledgeNote = {
      id: `note-${createUUID()}`,
      title: 'Untitled Note',
      content: '',
      tags: [],
      pinned: false,
      updatedAt: new Date().toISOString(),
    };
    updateRoom(room.id, (r) => ({ ...r, notes: [newNote, ...r.notes] }));
    setEditingNoteId(newNote.id);
  };

  const handleAddResource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !resTitle.trim() || !resUrl.trim()) return;
    const item: KnowledgeResource = {
      id: `res-${createUUID()}`,
      title: resTitle.trim(),
      kind: resKind,
      urlOrRef: resUrl.trim(),
      summary: resSummary.trim(),
    };
    updateRoom(room.id, (r) => ({ ...r, resources: [item, ...r.resources] }));
    setResTitle('');
    setResUrl('');
    setResSummary('');
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !taskTitle.trim()) return;
    const t: RoomTask = {
      id: `task-${createUUID()}`,
      title: taskTitle.trim(),
      completed: false,
      priority: taskPriority,
      ...(taskDue ? { dueDate: taskDue } : {}),
    };
    updateRoom(room.id, (r) => ({ ...r, tasks: [t, ...r.tasks] }));
    setTaskTitle('');
    setTaskDue('');
  };

  const requestDestructiveAction = (action: () => void) => {
    if (kidMode && !parentAccessOpen) {
      onRequestParentalApproval?.(action);
      return;
    }
    action();
  };

  const openTaskCount = room.tasks.filter((t) => !t.completed).length;
  const isChildSurface = kidMode && !parentAccessOpen;
  const canEdit = Boolean(onUpdateRoom) && !isChildSurface;
  // Keep mutation handlers inert even if a stale event fires during a surface
  // transition. The child caller omits onUpdateRoom entirely.
  const updateRoom: NonNullable<KnowledgeDrawerProps['onUpdateRoom']> = canEdit
    ? onUpdateRoom!
    : () => undefined;

  return (
    <aside className={`fixed top-4 right-4 bottom-24 w-[min(430px,calc(100vw-2rem))] bg-[var(--m-surface)] border border-[var(--m-border)] rounded-2xl shadow-xl flex flex-col overflow-hidden z-30${isChildSurface ? ' child-mode-surface child-knowledge-drawer' : ''}`}>
      {/* Header */}
      <div className="px-5 pt-4 pb-3 border-b border-[var(--m-border)] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--m-text-muted)]">
            <span>Floor {room.floor}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{room.subAgentName}</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[var(--m-text)] truncate">
            {room.name}
          </h2>
        </div>
        <button
          onClick={onClose}
          aria-label="Close knowledge drawer"
          className="p-2 rounded-lg text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)] hover:text-[var(--m-text)] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Room Switcher */}
      <div className={`px-4 py-2.5 border-b border-[var(--m-border)] flex items-center overflow-x-auto manor-scroll bg-[var(--m-surface-muted)]${isChildSurface ? ' child-room-switcher gap-4' : ' gap-1.5'}`}>
        {rooms.map((r) => (
          <button
            key={r.id}
            onClick={() => {
              onSelectRoom(r.id);
              setEditingNoteId(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              r.id === room.id
                ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                : 'text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
            }`}
          >
            {r.name}
          </button>
        ))}
      </div>

      {/* Section Tabs */}
      <div className={`px-4 pt-2.5 pb-2 border-b border-[var(--m-border)] flex items-center overflow-x-auto manor-scroll${isChildSurface ? ' child-vault-tabs gap-4' : ' gap-1'}`}>
        {(
          [
            { id: 'notes', label: `Notes (${room.notes.length})`, icon: BookOpen },
            { id: 'resources', label: `Links (${room.resources.length})`, icon: Link2 },
            { id: 'tasks', label: `Tasks (${openTaskCount})`, icon: CheckSquare },
            ...(!kidMode || parentAccessOpen
              ? ([{ id: 'agent', label: 'Sub-Agent' }] as const)
              : []),
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
              tab === t.id
                ? 'bg-[var(--m-surface-muted)] text-[var(--m-text)]'
                : 'text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto manor-scroll p-4 space-y-4">
        {tab === 'notes' && (
          <>
            <div className={`flex items-center${isChildSurface ? ' child-note-create gap-4' : ' gap-2'}`}>
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--m-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search room notes..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none focus:border-[var(--m-border)]"
                />
              </div>
              {canEdit && (
                <button
                  onClick={handleAddNote}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-lg hover:bg-[#5e7855] transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Note
                </button>
              )}
            </div>

            {filteredNotes.length === 0 && (
              <p className="text-xs text-[var(--m-text-muted)] py-6 text-center">
                No notes yet in {room.name}. Add one to feed {room.subAgentName}.
              </p>
            )}

            <div className="space-y-3">
              {filteredNotes.map((note) => {
                const isEditing = canEdit && editingNoteId === note.id;
                return (
                  <div
                    key={note.id}
                    className="p-3.5 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] space-y-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          value={note.title}
                          onChange={(e) =>
                            updateRoom(room.id, (r) => ({
                              ...r,
                              notes: r.notes.map((n) =>
                                n.id === note.id
                                  ? {
                                      ...n,
                                      title: e.target.value,
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : n,
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-sm font-semibold bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                        />
                        <textarea
                          rows={5}
                          value={note.content}
                          onChange={(e) =>
                            updateRoom(room.id, (r) => ({
                              ...r,
                              notes: r.notes.map((n) =>
                                n.id === note.id
                                  ? {
                                      ...n,
                                      content: e.target.value,
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : n,
                              ),
                            }))
                          }
                          placeholder="Write markdown notes for this room's sub-agent..."
                          className="w-full px-2.5 py-2 text-xs leading-relaxed bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                        />
                        <input
                          value={note.tags.join(', ')}
                          onChange={(e) =>
                            updateRoom(room.id, (r) => ({
                              ...r,
                              notes: r.notes.map((n) =>
                                n.id === note.id
                                  ? {
                                      ...n,
                                      tags: e.target.value
                                        .split(',')
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    }
                                  : n,
                              ),
                            }))
                          }
                          placeholder="Tags (comma-separated)"
                          className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            onClick={() => setEditingNoteId(null)}
                            className="px-3 py-1.5 text-xs font-medium bg-[var(--m-text)] text-[var(--m-surface)] rounded-lg hover:opacity-85"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className={`flex items-start justify-between${isChildSurface ? ' gap-4' : ' gap-2'}`}>
                          <button
                            onClick={() => { if (canEdit) setEditingNoteId(note.id); }}
                            className="text-left min-w-0 flex-1"
                          >
                            <h3 className="text-sm font-semibold text-[var(--m-text)] truncate">
                              {note.title}
                            </h3>
                            <p className="text-[11px] text-[var(--m-text-muted)] tabular-nums">
                              {note.tags.length > 0 ? note.tags.join(' · ') : 'Unfiled'}
                              {note.pinned ? ' · Pinned' : ''}
                            </p>
                          </button>
                          {canEdit && (
                          <div className={`flex items-center shrink-0${isChildSurface ? ' child-note-action-buttons gap-4' : ' gap-1'}`}>
                            <button
                              onClick={() =>
                                updateRoom(room.id, (r) => ({
                                  ...r,
                                  notes: r.notes.map((n) =>
                                    n.id === note.id ? { ...n, pinned: !n.pinned } : n,
                                  ),
                                }))
                              }
                              aria-label="Toggle pin"
                              className={`p-1.5 rounded-md transition-colors ${
                                note.pinned
                                  ? 'text-[#b57a45] bg-[var(--m-surface-muted)]'
                                  : 'text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() =>
                                requestDestructiveAction(() =>
                                  updateRoom(room.id, (r) => ({
                                    ...r,
                                    notes: r.notes.filter((n) => n.id !== note.id),
                                  })),
                                )
                              }
                              aria-label="Delete note"
                              className="p-1.5 rounded-md text-[var(--m-text-muted)] hover:text-[#b44b4b] hover:bg-[var(--m-surface-muted)] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          )}
                        </div>
                        <div
                          onClick={() => { if (canEdit) setEditingNoteId(note.id); }}
                          className={`${canEdit ? 'cursor-text' : ''} pt-0.5`}
                        >
                          <MarkdownText
                            content={note.content || 'Click to write...'}
                            childMode={isChildSurface}
                            onExternalLink={onExternalLink}
                          />
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {tab === 'resources' && (
          <>
            {canEdit && (
            <form
              onSubmit={handleAddResource}
              className="p-3.5 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] space-y-2.5"
            >
              <div className="flex gap-2">
                <input
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="Resource title"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                />
                <select
                  value={resKind}
                  onChange={(e) =>
                    setResKind(e.target.value as KnowledgeResource['kind'])
                  }
                  className="px-2 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                >
                  <option value="link">Link</option>
                  <option value="doc">Doc</option>
                  <option value="book">Book</option>
                  <option value="snippet">Snippet</option>
                </select>
              </div>
              <input
                value={resUrl}
                onChange={(e) => setResUrl(e.target.value)}
                placeholder="URL or shelf reference"
                className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
              <textarea
                rows={2}
                value={resSummary}
                onChange={(e) => setResSummary(e.target.value)}
                placeholder="Short summary for the room sub-agent"
                className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
              <button
                type="submit"
                className="w-full py-1.5 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-lg hover:bg-[#5e7855] transition-colors"
              >
                Save Resource
              </button>
            </form>
            )}

            <div className="space-y-2.5">
              {room.resources.map((res) => (
                <div
                  key={res.id}
                  className="p-3 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[11px] text-[var(--m-text-muted)] capitalize">
                      {res.kind} · {res.urlOrRef}
                    </div>
                    <h4 className="text-sm font-medium text-[var(--m-text)] truncate">
                      {res.title}
                    </h4>
                    {res.summary && (
                      <p className="text-xs text-[var(--m-text-muted)] leading-relaxed">
                        {res.summary}
                      </p>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      onClick={() =>
                        requestDestructiveAction(() =>
                          updateRoom(room.id, (r) => ({
                            ...r,
                            resources: r.resources.filter((x) => x.id !== res.id),
                          })),
                        )
                      }
                      aria-label="Delete resource"
                      className="p-1.5 text-[var(--m-text-muted)] hover:text-[#b44b4b] rounded-md shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'tasks' && (
          <>
            {canEdit && (
            <form
              onSubmit={handleAddTask}
              className={`p-3.5 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] space-y-2${isChildSurface ? ' child-task-form' : ''}`}
            >
              <input
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Add a task to this room..."
                className="w-full px-2.5 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
              <div className="flex gap-2">
                <select
                  value={taskPriority}
                  onChange={(e) =>
                    setTaskPriority(e.target.value as RoomTask['priority'])
                  }
                  className="px-2 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                >
                  <option value="high">High priority</option>
                  <option value="medium">Medium priority</option>
                  <option value="low">Low priority</option>
                </select>
                <input
                  type="date"
                  value={taskDue}
                  onChange={(e) => setTaskDue(e.target.value)}
                  className="flex-1 px-2 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none tabular-nums"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-lg hover:bg-[#5e7855]"
                >
                  Add
                </button>
              </div>
            </form>
            )}

            <div className="space-y-2">
              {room.tasks.map((task) => (
                <div
                  key={task.id}
                  className={`p-3 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] flex items-start${isChildSurface ? ' child-task-row gap-4' : ' gap-2.5'}`}
                >
                  {canEdit ? (
                    <button
                      onClick={() =>
                        updateRoom(room.id, (r) => ({
                          ...r,
                          tasks: r.tasks.map((t) =>
                            t.id === task.id ? { ...t, completed: !t.completed } : t,
                          ),
                        }))
                      }
                      aria-label="Toggle task complete"
                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        task.completed
                          ? 'bg-[#6e8a64] border-[#6e8a64] text-white'
                          : 'border-[var(--m-border)] bg-[var(--m-surface-muted)]'
                      }`}
                    >
                      {task.completed && <Check className="w-3 h-3" />}
                    </button>
                  ) : (
                    <span aria-hidden="true" className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${task.completed ? 'bg-[#6e8a64] border-[#6e8a64] text-white' : 'border-[var(--m-border)]'}`}>
                      {task.completed && <Check className="w-3 h-3" />}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-medium ${
                        task.completed
                          ? 'line-through text-[var(--m-text-muted)]'
                          : 'text-[var(--m-text)]'
                      }`}
                    >
                      {task.title}
                    </p>
                    <p className="text-[11px] text-[var(--m-text-muted)] capitalize tabular-nums">
                      {task.priority}
                      {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      onClick={() =>
                        requestDestructiveAction(() =>
                          updateRoom(room.id, (r) => ({
                            ...r,
                            tasks: r.tasks.filter((t) => t.id !== task.id),
                          })),
                        )
                      }
                      aria-label="Delete task"
                      className="p-1 text-[var(--m-text-muted)] hover:text-[#b44b4b]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'agent' && (
          <div className="space-y-3">
            <p className="text-xs text-[var(--m-text-muted)] leading-relaxed">
              This sub-agent reads all notes, links, and tasks saved in {room.name} whenever a LangGraph workflow visits this room.
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--m-text)]">
                Sub-Agent Name
              </span>
              <input
                value={room.subAgentName}
                onChange={(e) =>
                  updateRoom(room.id, (r) => ({ ...r, subAgentName: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--m-text)]">Role Summary</span>
              <input
                value={room.subAgentRole}
                onChange={(e) =>
                  updateRoom(room.id, (r) => ({ ...r, subAgentRole: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--m-text)]">
                System Prompt Instructions
              </span>
              <textarea
                rows={7}
                value={room.systemPrompt}
                onChange={(e) =>
                  updateRoom(room.id, (r) => ({ ...r, systemPrompt: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs leading-relaxed bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
            </label>
          </div>
        )}
      </div>
    </aside>
  );
}
