import { DEFAULT_ITEMS } from '@/lib/default-data';
import type { ManorRoom, ManorState, RoomItem } from '@/lib/types';

export interface ItemWorldPosition {
  x: number;
  y: number;
  z: number;
}

/** Convert an item's room-local offset into the manor's world space. */
export function getItemWorldPosition(
  item: Pick<RoomItem, 'x' | 'y' | 'z'>,
  room: Pick<ManorRoom, 'bounds'>,
): ItemWorldPosition {
  return {
    x: room.bounds.cx + item.x,
    y: room.bounds.cy + item.y,
    z: room.bounds.cz + item.z,
  };
}

/**
 * Restore built-in furniture to its original room and transform without
 * deleting content or discarding the owner's colors, labels, and note links.
 * Custom items have no stored original transform, so they are left untouched.
 */
export function resetBuiltInItemLayout(state: ManorState): ManorState {
  const defaults = new Map(DEFAULT_ITEMS.map((item) => [item.id, item]));
  let changed = false;
  const items = state.items.map((item) => {
    const original = defaults.get(item.id);
    if (!original) return item;
    if (
      item.roomId === original.roomId &&
      item.x === original.x &&
      item.y === original.y &&
      item.z === original.z &&
      item.rotationY === original.rotationY &&
      item.scale === original.scale
    ) {
      return item;
    }
    changed = true;
    return {
      ...item,
      roomId: original.roomId,
      x: original.x,
      y: original.y,
      z: original.z,
      rotationY: original.rotationY,
      scale: original.scale,
    };
  });
  return changed ? { ...state, items } : state;
}
