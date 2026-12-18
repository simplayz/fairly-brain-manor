import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { isChildRoomId } from '@/lib/application/child-scope-contract';
import type { ManorState } from '@/lib/types';

/**
 * Browser-local starting surface for scoped Pip. Saved adult state is fetched
 * only after adult authentication; this projection contains no saved chat,
 * custom avatar, hidden room, or furniture linked to a hidden room.
 */
export function createChildDefaultState(): ManorState {
  const fresh = structuredClone(DEFAULT_MANOR_STATE);
  fresh.rooms = fresh.rooms.filter(
    (room) => !room.hidden && isChildRoomId(room.id),
  );
  fresh.items = fresh.items.filter((item) => isChildRoomId(item.roomId));
  fresh.enableFloor3 = false;
  fresh.chatHistory = [];
  fresh.fairy.customGlbName = null;
  delete fresh.revision;
  return fresh;
}
