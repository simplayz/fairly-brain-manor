import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_ITEMS, DEFAULT_MANOR_STATE } from '@/lib/default-data';
import {
  getItemWorldPosition,
  resetBuiltInItemLayout,
} from '@/lib/application/item-layout';
import type { ManorState, RoomItem } from '@/lib/types';
import { applyRoomItemTransform } from '@/lib/three/item-transform';

function makeState(): ManorState {
  return structuredClone(DEFAULT_MANOR_STATE);
}

describe('furniture layout', () => {
  it('converts room-local item offsets to world-space coordinates', () => {
    const room = DEFAULT_MANOR_STATE.rooms.find((entry) => entry.id === 'library')!;
    const item = DEFAULT_ITEMS.find((entry) => entry.id === 'item-lib-table')!;

    expect(getItemWorldPosition(item, room)).toEqual({
      x: room.bounds.cx + item.x,
      y: room.bounds.cy + item.y,
      z: room.bounds.cz + item.z,
    });
    expect(getItemWorldPosition(item, room).x).not.toBe(item.x);
  });

  it('applies the same world-space transform to a live Three.js item', () => {
    const room = DEFAULT_MANOR_STATE.rooms.find((entry) => entry.id === 'library')!;
    const item = DEFAULT_ITEMS.find((entry) => entry.id === 'item-lib-table')!;
    const object = new THREE.Group();

    applyRoomItemTransform(object, { ...item, x: 0.75, z: -0.5 }, room);

    expect(object.position.toArray()).toEqual([
      room.bounds.cx + 0.75,
      room.bounds.cy + item.y,
      room.bounds.cz - 0.5,
    ]);
    expect(object.rotation.y).toBe(item.rotationY);
    expect(object.scale.x).toBe(item.scale);
    object.clear();
  });

  it('restores only built-in transforms and preserves content and customization', () => {
    const state = makeState();
    const original = DEFAULT_ITEMS.find((entry) => entry.id === 'item-lib-table')!;
    const custom: RoomItem = {
      ...original,
      id: 'item-custom-test',
      label: 'My custom table',
      x: 2.25,
      z: -1.75,
    };
    state.items = state.items.map((item) =>
      item.id === original.id
        ? {
            ...item,
            roomId: 'parlor',
            x: 3.1,
            y: 0.8,
            z: -2.2,
            rotationY: 2.4,
            scale: 1.6,
            label: 'My renamed reading table',
            primaryColor: '#112233',
            accentColor: '#445566',
            linkedNoteId: 'note-custom-link',
          }
        : item,
    );
    state.items.push(custom);
    const notesBefore = structuredClone(state.rooms);
    const itemCount = state.items.length;

    const reset = resetBuiltInItemLayout(state);
    const restored = reset.items.find((item) => item.id === original.id)!;

    expect(restored).toMatchObject({
      roomId: original.roomId,
      x: original.x,
      y: original.y,
      z: original.z,
      rotationY: original.rotationY,
      scale: original.scale,
      label: 'My renamed reading table',
      primaryColor: '#112233',
      accentColor: '#445566',
      linkedNoteId: 'note-custom-link',
    });
    expect(reset.items.find((item) => item.id === custom.id)).toEqual(custom);
    expect(reset.items).toHaveLength(itemCount);
    expect(reset.rooms).toEqual(notesBefore);
    expect(reset.chatHistory).toEqual(state.chatHistory);
    expect(state.items.find((item) => item.id === original.id)?.x).toBe(3.1);
  });

  it('is idempotent and does not resurrect deliberately deleted furniture', () => {
    const state = makeState();
    state.items = state.items.filter((item) => item.id !== 'item-lib-stool-1');

    const reset = resetBuiltInItemLayout(state);

    expect(reset).toBe(state);
    expect(reset.items.some((item) => item.id === 'item-lib-stool-1')).toBe(false);
    expect(resetBuiltInItemLayout(reset)).toBe(reset);
  });
});
