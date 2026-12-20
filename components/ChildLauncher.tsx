'use client';

import React from 'react';
import { BookOpen, Brain, Home, Lightbulb, RotateCcw, Sparkles, X, Youtube } from 'lucide-react';
import type { ChildAvatar } from '@/lib/application/child-preferences';
import type { ManorRoom } from '@/lib/types';
import type { ManorThemePreset } from '@/lib/themes';
import type { ChildActivityId } from '@/lib/application/child-preferences';
import { childAccentTextColor } from '@/lib/application/child-appearance';

export type { ChildAvatar };

const CHILD_ACTIVITIES = [
  { id: 'homework', label: 'Homework', prompt: 'Help me with my homework', icon: BookOpen },
  { id: 'fact', label: 'Fun fact', prompt: 'Tell me a fun fact about space', icon: Lightbulb },
  { id: 'story', label: 'Story', prompt: 'Make up a story with me', icon: Sparkles },
  { id: 'riddle', label: 'Riddle', prompt: 'Tell me a fun riddle', icon: Brain },
  { id: 'video', label: 'Video', prompt: '', icon: Youtube },
] as const;

const CHILD_AVATARS: Record<ChildAvatar, { emoji: string; label: string }> = {
  bunny: { emoji: '🐰', label: 'Bunny' },
  fox: { emoji: '🦊', label: 'Fox' },
  owl: { emoji: '🦉', label: 'Owl' },
  cat: { emoji: '🐱', label: 'Cat' },
};

const AVATAR_ORDER = Object.keys(CHILD_AVATARS) as ChildAvatar[];

interface ChildLauncherProps {
  rooms: ManorRoom[];
  activeRoomId: string;
  roomPickerOpen: boolean;
  avatar: ChildAvatar;
  activityCount: number;
  comfortableText: boolean;
  theme: ManorThemePreset;
  onStartActivity: (prompt: string, activityId: ChildActivityId) => void;
  onAskPip: () => void;
  onSelectRoom: (roomId: string) => void;
  onOpenRoomPicker: () => void;
  onBackToActivities: () => void;
  onCycleAvatar: () => void;
  onToggleBigText: () => void;
  onResetItemLayout: () => void;
  onHide: () => void;
}

export function nextChildAvatar(avatar: ChildAvatar): ChildAvatar {
  const index = AVATAR_ORDER.indexOf(avatar);
  return AVATAR_ORDER[(index + 1) % AVATAR_ORDER.length];
}

export function ChildLauncher({
  rooms,
  activeRoomId,
  roomPickerOpen,
  avatar,
  activityCount,
  comfortableText,
  theme,
  onStartActivity,
  onAskPip,
  onSelectRoom,
  onOpenRoomPicker,
  onBackToActivities,
  onCycleAvatar,
  onToggleBigText,
  onResetItemLayout,
  onHide,
}: ChildLauncherProps) {
  const ui = theme.ui;
  const friend = CHILD_AVATARS[avatar];

  return (
    <aside
      data-testid="child-launcher"
      aria-label={roomPickerOpen ? 'Choose a room' : 'Choose an activity'}
      className="child-launcher child-mode-surface fixed z-20 flex flex-col gap-3 overflow-y-auto overscroll-contain rounded-3xl border p-4 shadow-2xl"
      style={{
        backgroundColor: ui.surface,
        borderColor: ui.border,
        color: ui.text,
      }}
    >
      {roomPickerOpen ? (
        <>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Back to activities"
              onClick={onBackToActivities}
              className="child-secondary inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              <Home aria-hidden="true" size={22} />
              Back
            </button>
            <h2 className="child-heading min-w-0 flex-1 font-bold">Pick a room</h2>
            <button
              type="button"
              aria-label="Hide activity menu"
              title="Hide menu and explore"
              onClick={onHide}
              className="child-secondary inline-flex shrink-0 items-center justify-center rounded-xl border px-3 font-bold"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              <X aria-hidden="true" size={22} />
            </button>
          </div>
          <div className="child-choice-grid grid grid-cols-2">
            {rooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => onSelectRoom(room.id)}
                aria-pressed={activeRoomId === room.id}
                className="child-primary flex items-center justify-center gap-2 rounded-2xl border px-3 text-center font-bold active:scale-[.98]"
                style={{
                  backgroundColor: activeRoomId === room.id ? ui.accent : ui.surface,
                  borderColor: ui.border,
                  color: activeRoomId === room.id ? childAccentTextColor(ui.accent) : ui.text,
                }}
              >
                <span aria-hidden="true">🏠</span>
                <span>{room.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="child-heading font-bold">What should we do?</h2>
              <p className="child-copy" style={{ color: ui.textMuted }}>
                Pick one thing to learn.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onCycleAvatar}
                aria-label={`Choose animal friend. Current friend: ${friend.label}`}
                title="Choose your animal friend"
                className="child-secondary flex items-center justify-center gap-1 rounded-xl border px-3 font-bold"
                style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
              >
                <span aria-hidden="true" className="text-2xl">{friend.emoji}</span>
                <span className="child-avatar-label">{friend.label}</span>
              </button>
              <button
                type="button"
                aria-label="Hide activity menu"
                title="Hide menu and explore"
                onClick={onHide}
                className="child-secondary inline-flex items-center justify-center rounded-xl border px-3 font-bold"
                style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
              >
                <X aria-hidden="true" size={22} />
              </button>
            </div>
          </div>

          <div className="child-choice-grid child-activity-grid grid grid-cols-2">
            {CHILD_ACTIVITIES.map(({ id, label, prompt, icon: Icon }) => (
              <button
                key={id}
                type="button"
                data-testid="child-primary-choice"
                onClick={() => onStartActivity(prompt, id)}
                className="child-primary flex items-center justify-center gap-2 rounded-2xl border px-3 text-center font-bold active:scale-[.98]"
                style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
              >
                <Icon aria-hidden="true" size={24} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              data-testid="child-primary-choice"
              onClick={onAskPip}
              className="child-primary flex flex-1 items-center justify-center gap-2 rounded-2xl font-bold active:scale-[.98]"
              style={{ backgroundColor: ui.accent, color: childAccentTextColor(ui.accent) }}
            >
              <Sparkles aria-hidden="true" size={24} />
              Ask Pip
            </button>
            <button
              type="button"
              onClick={onOpenRoomPicker}
              className="child-secondary flex items-center justify-center gap-2 rounded-2xl border px-3 font-bold active:scale-[.98]"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              <Home aria-hidden="true" size={22} />
              Rooms
            </button>
          </div>

          <div className="child-launcher-footer flex items-center justify-between gap-3">
            <p className="child-copy child-activity-count" style={{ color: ui.textMuted }}>
              {activityCount ? `${activityCount} activities tried` : 'Ready when you are!'}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onToggleBigText}
                aria-pressed={comfortableText}
                className="child-secondary rounded-xl border px-3 font-bold"
                style={{
                  backgroundColor: comfortableText ? ui.accent : ui.surface,
                  borderColor: ui.border,
                  color: comfortableText ? childAccentTextColor(ui.accent) : ui.text,
                }}
              >
                Big Text
              </button>
              <button
                type="button"
                onClick={onResetItemLayout}
                aria-label="Reset furniture positions"
                className="child-secondary inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold"
                style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
                title="Put built-in furniture back in its original place. Notes, tasks, colors, and custom items are kept."
              >
                <RotateCcw aria-hidden="true" size={22} />
                <span aria-hidden="true" className="child-reset-label">Reset</span>
                <span aria-hidden="true" className="child-reset-label-wide">Reset furniture positions</span>
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
