/** Neutral constants shared by the child DTO and server workflow factory. */
export const CHILD_ROOM_IDS = ['library', 'parlor', 'turret', 'atelier'] as const;
export type ChildRoomId = (typeof CHILD_ROOM_IDS)[number];
export const CHILD_DEFAULT_ROOM_ID: ChildRoomId = 'atelier';
export const CHILD_SCOPE_VERSION = 1;
export const CHILD_WORKFLOW_NODE_IDS = [
  'start',
  'router',
  'child-room',
  'synthesizer',
  'end',
] as const;

export function isChildRoomId(value: string): value is ChildRoomId {
  return (CHILD_ROOM_IDS as readonly string[]).includes(value);
}
