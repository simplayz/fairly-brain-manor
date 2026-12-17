export type FloorMaterialId =
  | 'oak'
  | 'terracotta'
  | 'moss_stone'
  | 'birch'
  | 'slate';

export type LightingMood = 'daylight' | 'sunset' | 'twilight';

export type FairyExpression = 'normal' | 'curious' | 'happy' | 'thinking';

export type FloorViewMode = 'all' | 'floor1' | 'floor2' | 'floor3';

export type CameraPreset =
  | 'diorama'
  | 'library'
  | 'parlor'
  | 'turret'
  | 'atelier'
  | 'observatory'
  | 'fairy';

export type ItemCatalogType =
  | 'bookshelf'
  | 'round_table'
  | 'worktable'
  | 'sofa'
  | 'chair'
  | 'stool'
  | 'lantern'
  | 'floor_lamp'
  | 'plant_pot'
  | 'crystal_orb'
  | 'scroll_rack'
  | 'tea_table'
  | 'chest'
  | 'easel'
  | 'mushroom_lamp'
  | 'globe';

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  updatedAt: string;
}

export interface KnowledgeResource {
  id: string;
  title: string;
  kind: 'link' | 'doc' | 'snippet' | 'book';
  urlOrRef: string;
  summary: string;
}

export interface RoomTask {
  id: string;
  title: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  dueDate?: string;
}

export interface RoomItem {
  id: string;
  roomId: string;
  type: ItemCatalogType;
  label: string;
  /** Local coordinates relative to the room floor center */
  x: number;
  y: number;
  z: number;
  rotationY: number;
  scale: number;
  primaryColor: string;
  accentColor: string;
  linkedNoteId?: string;
}

export interface ManorRoom {
  id: string;
  name: string;
  floor: 1 | 2 | 3;
  description: string;
  /** World-space bounds center and footprint */
  bounds: {
    cx: number;
    cy: number; // floor surface Y
    cz: number;
    width: number;
    depth: number;
    height: number;
  };
  /** Visual customization */
  wallColor: string;
  trimColor: string;
  rugColor: string;
  floorMaterial: FloorMaterialId;
  lampIntensity: number;
  /** Sub-agent configuration for LangChain DeepAgents */
  subAgentName: string;
  subAgentRole: string;
  systemPrompt: string;
  /** Knowledge vault */
  notes: KnowledgeNote[];
  resources: KnowledgeResource[];
  tasks: RoomTask[];
  /** True for custom user-added rooms */
  isCustom?: boolean;
  hidden?: boolean;
}

export type FairyHairStyle = 'buns' | 'bob' | 'pixie' | 'crown';
export type FairyWingStyle = 'butterfly' | 'moth' | 'leaf' | 'starlight';
export type FairyWandStyle = 'star' | 'acorn' | 'crystal' | 'quill';

export interface FairyCustomization {
  name: string;
  persona: string;
  greeting: string;
  skinColor: string;
  hairColor: string;
  hairStyle: FairyHairStyle;
  dressColor: string;
  accentColor: string;
  wingColor: string;
  wingStyle: FairyWingStyle;
  wandStyle: FairyWandStyle;
  scale: number;
  voxelDetail: 'chunky' | 'fine';
  hoverSpeed: number;
  sparkleTrail: boolean;
  /** If user uploaded a custom .glb file */
  customGlbName?: string | null;
  pixelizeCustomGlb: boolean;
}

export type GraphNodeType =
  | 'start'
  | 'router'
  | 'subagent'
  | 'tool'
  | 'review'
  | 'synthesizer'
  | 'end';

export interface StateGraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  roomId?: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  x: number;
  y: number;
}

export interface StateGraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  isConditional?: boolean;
}

export interface StateGraphWorkflow {
  id: string;
  name: string;
  description: string;
  stateFields: { name: string; type: string; reducer: string }[];
  nodes: StateGraphNode[];
  edges: StateGraphEdge[];
  updatedAt: string;
}

export interface AgentRunStep {
  nodeId: string;
  nodeLabel: string;
  nodeType: GraphNodeType;
  roomId?: string;
  roomName?: string;
  summary: string;
  output: string;
  suggestedTasks?: { title: string; priority: 'low' | 'medium' | 'high'; roomId: string }[];
  suggestedNote?: { title: string; content: string; roomId: string };
  /** Real wall-clock duration measured around the node executor (F-01). */
  durationMs: number;
  /** Actual tool invocations performed by the node (F-01). */
  toolCalls?: { name: string; args: string; result: string }[];
}

export interface HitlOption {
  label: string;
  value: string;
  description?: string;
}

export interface HitlRequirement {
  id: string;
  title: string;
  reason: string;
  requiredInputs: string[];
  options: HitlOption[];
  approvalLabel?: string;
  targetRoomId?: string;
  status: 'pending' | 'resolved' | 'dismissed';
  resolution?: string;
  /** Which server-side interrupt produced this card (F-01). */
  kind?: 'supervisor' | 'review';
  /** Checkpointer thread to resume when the user answers (F-01). */
  threadId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  steps?: AgentRunStep[];
  visitedRooms?: string[];
  suggestedTasks?: { title: string; priority: 'low' | 'medium' | 'high'; roomId: string; accepted?: boolean }[];
  suggestedNote?: { title: string; content: string; roomId: string; accepted?: boolean };
  suggestedTaskUpdates?: { roomId: string; title: string; newTitle?: string; priority?: 'low' | 'medium' | 'high'; accepted?: boolean }[];
  suggestedNoteUpdates?: { roomId: string; title: string; newTitle?: string; content?: string; accepted?: boolean }[];
  hitl?: HitlRequirement;
  isIntake?: boolean;
  /** Server checkpointer / SSE session linkage (added with LangGraph runtime). */
  threadId?: string;
}

export interface ManorState {
  version: number;
  /**
   * Monotonic persistence revision (optimistic concurrency). Not stored as a
   * user field — read from `manor_settings.revision` and echoed on PUT.
   */
  revision?: number;
  manorName: string;
  themeId?: string;
  roofColor: string;
  roofAccentColor: string;
  exteriorWallColor: string;
  shutterColor: string;
  enableFloor3: boolean;
  rooms: ManorRoom[];
  items: RoomItem[];
  fairy: FairyCustomization;
  workflow: StateGraphWorkflow;
  chatHistory: ChatMessage[];
}

export interface ItemCatalogEntry {
  type: ItemCatalogType;
  name: string;
  category: 'Furniture' | 'Lighting' | 'Knowledge' | 'Decor';
  defaultPrimary: string;
  defaultAccent: string;
  description: string;
}
