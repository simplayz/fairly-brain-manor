import type * as THREE from 'three';
import { getItemWorldPosition } from '@/lib/application/item-layout';
import type { ManorRoom, RoomItem } from '@/lib/types';

/** Apply the same room-local transform during scene construction and live edits. */
export function applyRoomItemTransform(
  object: Pick<THREE.Object3D, 'position' | 'rotation' | 'scale'>,
  item: Pick<RoomItem, 'x' | 'y' | 'z' | 'rotationY' | 'scale'>,
  room: Pick<ManorRoom, 'bounds'>,
): void {
  const world = getItemWorldPosition(item, room);
  object.position.set(world.x, world.y, world.z);
  object.rotation.y = item.rotationY;
  object.scale.setScalar(item.scale);
}
