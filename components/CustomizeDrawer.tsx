'use client';

import React, { useState } from 'react';
import { Check, Copy, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { ITEM_CATALOG, ROOM_SWATCHES } from '@/lib/default-data';
import { MANOR_THEMES, ManorThemeId } from '@/lib/themes';
import {
  FloorMaterialId,
  ItemCatalogType,
  ManorRoom,
  ManorState,
  RoomItem,
} from '@/lib/types';

interface CustomizeDrawerProps {
  state: ManorState;
  activeRoomId: string;
  selectedItemId: string | null;
  onSelectRoom: (roomId: string) => void;
  onUpdateState: (updater: (prev: ManorState) => ManorState) => void;
  onUpdateRoom: (roomId: string, updater: (room: ManorRoom) => ManorRoom) => void;
  onAddItem: (type: ItemCatalogType) => void;
  onUpdateItem: (itemId: string, updater: (item: RoomItem) => RoomItem) => void;
  onDuplicateItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onResetItemLayout: () => void;
  onToggleFloor3: () => void;
  onAddCustomRoom: () => void;
  onDeleteCustomRoom: (roomId: string) => void;
  onApplyTheme: (themeId: ManorThemeId) => void;
  onClose: () => void;
}

type CustomizeTab = 'room' | 'item' | 'catalog';

const FLOOR_OPTIONS: { id: FloorMaterialId; label: string }[] = [
  { id: 'oak', label: 'Warm Oak' },
  { id: 'birch', label: 'Pale Birch' },
  { id: 'terracotta', label: 'Terracotta' },
  { id: 'moss_stone', label: 'Moss Stone' },
  { id: 'slate', label: 'Slate Tile' },
];

export function CustomizeDrawer({
  state,
  activeRoomId,
  selectedItemId,
  onSelectRoom,
  onUpdateState,
  onUpdateRoom,
  onAddItem,
  onUpdateItem,
  onDuplicateItem,
  onDeleteItem,
  onResetItemLayout,
  onToggleFloor3,
  onAddCustomRoom,
  onDeleteCustomRoom,
  onApplyTheme,
  onClose,
}: CustomizeDrawerProps) {
  const [tab, setTab] = useState<CustomizeTab>(selectedItemId ? 'item' : 'room');
  const [catFilter, setCatFilter] = useState<string>('All');

  // F-12: a selection made in the 3D view while this drawer is open must
  // switch to the "Selected Item" tab (the mount-time initial value alone
  // never updated again). Render-time adjustment per the React docs —
  // avoids an effect that only re-fires setState.
  const [prevSelectedId, setPrevSelectedId] = useState<string | null>(
    selectedItemId,
  );
  if (selectedItemId !== prevSelectedId) {
    setPrevSelectedId(selectedItemId);
    if (selectedItemId) setTab('item');
  }

  const room = state.rooms.find((r) => r.id === activeRoomId) ?? state.rooms[0];
  const selectedItem = state.items.find((i) => i.id === selectedItemId) ?? null;

  const categories = ['All', 'Knowledge', 'Furniture', 'Lighting', 'Decor'];
  const catalog = ITEM_CATALOG.filter(
    (entry) => catFilter === 'All' || entry.category === catFilter,
  );

  return (
    <aside className="fixed top-4 right-4 bottom-24 w-[min(390px,calc(100vw-2rem))] bg-[var(--m-surface)] border border-[var(--m-border)] rounded-2xl shadow-xl flex flex-col overflow-hidden z-30">
      <div className="px-5 pt-4 pb-3 border-b border-[var(--m-border)] flex items-center justify-between">
        <div>
          <p className="text-xs text-[var(--m-text-muted)]">Manor Customizer</p>
          <h2 className="font-display text-xl font-semibold text-[var(--m-text)]">
            Rooms & Items
          </h2>
        </div>
        <button
          onClick={onClose}
          aria-label="Close customizer"
          className="p-2 rounded-lg text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-4 py-2.5 border-b border-[var(--m-border)] flex items-center gap-1 bg-[var(--m-surface-muted)]">
        {(
          [
            { id: 'room', label: 'Room & Roof' },
            { id: 'item', label: 'Selected Item' },
            { id: 'catalog', label: 'Add Item' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              tab === t.id
                ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                : 'text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto manor-scroll p-4 space-y-5">
        <section
          aria-label="Furniture layout"
          className="rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-3 space-y-2"
        >
          <button
            type="button"
            onClick={onResetItemLayout}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[var(--m-border)] bg-[var(--m-surface)] px-3 text-xs font-semibold text-[var(--m-text)]"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            Reset furniture positions
          </button>
          <p className="text-[11px] leading-relaxed text-[var(--m-text-muted)]">
            Restore built-in furniture to its original room, position, rotation, and scale. Notes, tasks, colors, links, and custom items are kept.
          </p>
        </section>

        {tab === 'room' && room && (
          <>
            {/* Color Theme Presets */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-[var(--m-text)] block">
                Color Theme
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {MANOR_THEMES.map((preset) => {
                  const active = (state.themeId ?? 'rosewater') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onApplyTheme(preset.id)}
                      className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                        active
                          ? 'bg-[var(--m-text)] text-[var(--m-surface)] border-[var(--m-text)]'
                          : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] border-[var(--m-border)] hover:bg-[var(--m-surface-muted)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <span className="truncate">{preset.name}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                        <div
                          className={`text-[10px] truncate ${
                            active ? 'text-[var(--m-surface)]' : 'text-[var(--m-text-muted)]'
                          }`}
                        >
                          {preset.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center shrink-0">
                        {preset.swatches.map((hex, idx) => (
                          <span
                            key={`${preset.id}-sw-${idx}`}
                            className="w-4 h-4 rounded-full border border-white/80 -ml-1 first:ml-0"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <hr className="border-[var(--m-border)]" />

            {/* Active Room Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--m-text)]">
                  Active Room
                </span>
                <button
                  onClick={onAddCustomRoom}
                  className="text-xs font-medium text-[#56744e] hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Annex Room
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {state.rooms.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => onSelectRoom(r.id)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      r.id === room.id
                        ? 'bg-[#6e8a64] text-[#faf7f2]'
                        : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                    }`}
                  >
                    {r.name} · F{r.floor}
                  </button>
                ))}
              </div>
            </div>

            {/* Room Name & Delete if custom */}
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--m-text-muted)]">Room Name</span>
                <input
                  value={room.name}
                  onChange={(e) =>
                    onUpdateRoom(room.id, (r) => ({ ...r, name: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                />
              </label>

              {room.isCustom && (
                <button
                  onClick={() => onDeleteCustomRoom(room.id)}
                  className="text-xs text-[#a84646] hover:underline flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove custom room
                </button>
              )}
            </div>

            {/* Floor Material */}
            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--m-text-muted)]">
                Floor Material
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FLOOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() =>
                      onUpdateRoom(room.id, (r) => ({ ...r, floorMaterial: opt.id }))
                    }
                    className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-colors ${
                      room.floorMaterial === opt.id
                        ? 'bg-[var(--m-text)] text-[var(--m-surface)] border-[var(--m-text)]'
                        : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] border-[var(--m-border)] hover:bg-[var(--m-surface-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Wall / Trim / Rug Swatches */}
            <div className="space-y-3">
              <div>
                <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                  Wall Plaster Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {ROOM_SWATCHES.walls.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateRoom(room.id, (r) => ({ ...r, wallColor: hex }))
                      }
                      aria-label={`Wall color ${hex}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        room.wallColor === hex
                          ? 'border-[var(--m-text)] scale-110'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                  Wood Trim Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {ROOM_SWATCHES.trim.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateRoom(room.id, (r) => ({ ...r, trimColor: hex }))
                      }
                      aria-label={`Trim color ${hex}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        room.trimColor === hex
                          ? 'border-[var(--m-text)] scale-110'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                  Rug Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {ROOM_SWATCHES.rugs.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateRoom(room.id, (r) => ({ ...r, rugColor: hex }))
                      }
                      aria-label={`Rug color ${hex}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        room.rugColor === hex
                          ? 'border-[var(--m-text)] scale-110'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Warm Lamp Intensity */}
            <label className="block space-y-1">
              <div className="flex justify-between text-xs text-[var(--m-text-muted)] tabular-nums">
                <span>Room Lantern Glow</span>
                <span>{room.lampIntensity.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={3.0}
                step={0.1}
                value={room.lampIntensity}
                onChange={(e) =>
                  onUpdateRoom(room.id, (r) => ({
                    ...r,
                    lampIntensity: parseFloat(e.target.value),
                  }))
                }
                className="w-full accent-[#b8864c]"
              />
            </label>

            <hr className="border-[var(--m-border)]" />

            {/* Exterior & Floor 3 Expansion */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[var(--m-text)]">
                Manor Exterior & Floors
              </h3>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[var(--m-text)]">
                    Floor 3: Sky Observatory
                  </div>
                  <div className="text-[11px] text-[var(--m-text-muted)]">
                    Add the upper lantern strategy tower
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={state.enableFloor3}
                  onChange={onToggleFloor3}
                  className="w-4 h-4 accent-[#6e8a64]"
                />
              </label>

              <div>
                <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                  Main Roof Shingles
                </span>
                <div className="flex flex-wrap gap-2">
                  {ROOM_SWATCHES.roofs.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateState((prev) => ({ ...prev, roofColor: hex }))
                      }
                      aria-label={`Roof color ${hex}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        state.roofColor === hex
                          ? 'border-[var(--m-text)] scale-110'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                  Accent Shingles (Turret & Wing)
                </span>
                <div className="flex flex-wrap gap-2">
                  {ROOM_SWATCHES.roofs.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateState((prev) => ({ ...prev, roofAccentColor: hex }))
                      }
                      aria-label={`Accent roof color ${hex}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        state.roofAccentColor === hex
                          ? 'border-[var(--m-text)] scale-110'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'item' && (
          <>
            {!selectedItem ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm font-medium text-[var(--m-text)]">
                  No item selected
                </p>
                <p className="text-xs text-[var(--m-text-muted)] max-w-[240px] mx-auto">
                  Click any piece of furniture inside the 3D manor to move, rotate, recolor, or link it to a note.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--m-text-muted)]">Label</span>
                  <input
                    value={selectedItem.label}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, (it) => ({
                        ...it,
                        label: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--m-text-muted)] tabular-nums">
                      <span>Position X</span>
                      <span>{selectedItem.x.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={-3.4}
                      max={3.4}
                      step={0.05}
                      value={selectedItem.x}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          x: parseFloat(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6e8a64]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--m-text-muted)] tabular-nums">
                      <span>Position Z</span>
                      <span>{selectedItem.z.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={-2.3}
                      max={2.3}
                      step={0.05}
                      value={selectedItem.z}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          z: parseFloat(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6e8a64]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--m-text-muted)] tabular-nums">
                      <span>Rotate</span>
                      <span>{Math.round((selectedItem.rotationY * 180) / Math.PI)}°</span>
                    </div>
                    <input
                      type="range"
                      min={-Math.PI}
                      max={Math.PI}
                      step={0.05}
                      value={selectedItem.rotationY}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          rotationY: parseFloat(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6e8a64]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--m-text-muted)] tabular-nums">
                      <span>Scale</span>
                      <span>{selectedItem.scale.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.7}
                      step={0.05}
                      value={selectedItem.scale}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          scale: parseFloat(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6e8a64]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--m-text-muted)]">
                      Primary Color
                    </span>
                    <input
                      type="color"
                      value={selectedItem.primaryColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          primaryColor: e.target.value,
                        }))
                      }
                      className="w-full h-9 rounded-lg border border-[var(--m-border)] cursor-pointer bg-[var(--m-surface-muted)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--m-text-muted)]">
                      Accent Color
                    </span>
                    <input
                      type="color"
                      value={selectedItem.accentColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, (it) => ({
                          ...it,
                          accentColor: e.target.value,
                        }))
                      }
                      className="w-full h-9 rounded-lg border border-[var(--m-border)] cursor-pointer bg-[var(--m-surface-muted)]"
                    />
                  </label>
                </div>

                {/* Move item to another room */}
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--m-text-muted)]">
                    Assigned Room
                  </span>
                  <select
                    value={selectedItem.roomId}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, (it) => ({
                        ...it,
                        roomId: e.target.value,
                        x: 0,
                        z: 0,
                      }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                  >
                    {state.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} (Floor {r.floor})
                      </option>
                    ))}
                  </select>
                </label>

                {/* F-12: the "link it to a note" affordance promised in the
                    empty-state copy — bind this item to a knowledge note. */}
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--m-text-muted)]">
                    Linked Note
                  </span>
                  <select
                    value={selectedItem.linkedNoteId ?? ''}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, (it) => ({
                        ...it,
                        linkedNoteId: e.target.value || undefined,
                      }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                  >
                    <option value="">No linked note</option>
                    {state.rooms.flatMap((r) =>
                      r.notes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title} — {r.name}
                        </option>
                      )),
                    )}
                  </select>
                </label>

                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => onDuplicateItem(selectedItem.id)}
                    className="flex-1 py-2 text-xs font-medium bg-[var(--m-surface-muted)] text-[var(--m-text)] rounded-lg hover:bg-[var(--m-surface-muted)] flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplicate
                  </button>
                  <button
                    onClick={() => onDeleteItem(selectedItem.id)}
                    className="flex-1 py-2 text-xs font-medium bg-[#f2dfdf] text-[#9e3e3e] rounded-lg hover:bg-[#e8cfcf] flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'catalog' && (
          <div className="space-y-3">
            <div className="text-xs text-[var(--m-text-muted)]">
              Placing into <span className="font-semibold text-[var(--m-text)]">{room?.name}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCatFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    catFilter === cat
                      ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                      : 'bg-[var(--m-surface-muted)] text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {catalog.map((entry) => (
                <button
                  key={entry.type}
                  onClick={() => onAddItem(entry.type)}
                  className="text-left p-3 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] hover:border-[var(--m-border)] hover:bg-[var(--m-surface-muted)] transition-colors space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-white/60"
                      style={{ backgroundColor: entry.defaultPrimary }}
                    />
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-white/60 -ml-2.5"
                      style={{ backgroundColor: entry.defaultAccent }}
                    />
                    <span className="text-xs font-semibold text-[var(--m-text)] truncate">
                      {entry.name}
                    </span>
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--m-text-muted)]">
                    {entry.description}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
