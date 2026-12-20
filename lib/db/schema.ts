import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const manorSettings = sqliteTable('manor_settings', {
  id: text('id').primaryKey(),
  version: integer('version').notNull().default(1),
  manorName: text('manor_name').notNull(),
  themeId: text('theme_id').notNull().default('rosewater'),
  roofColor: text('roof_color').notNull(),
  roofAccentColor: text('roof_accent_color').notNull(),
  exteriorWallColor: text('exterior_wall_color').notNull(),
  shutterColor: text('shutter_color').notNull(),
  enableFloor3: integer('enable_floor_3').notNull().default(0),
  fairyJson: text('fairy_json').notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const rooms = sqliteTable('rooms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  floor: integer('floor').notNull().default(1),
  description: text('description').notNull().default(''),
  boundsJson: text('bounds_json').notNull(),
  wallColor: text('wall_color').notNull(),
  trimColor: text('trim_color').notNull(),
  rugColor: text('rug_color').notNull(),
  floorMaterial: text('floor_material').notNull().default('oak'),
  lampIntensity: real('lamp_intensity').notNull().default(1.4),
  subAgentName: text('sub_agent_name').notNull(),
  subAgentRole: text('sub_agent_role').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  isCustom: integer('is_custom').notNull().default(0),
  hidden: integer('hidden').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const roomItems = sqliteTable('room_items', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  label: text('label').notNull(),
  x: real('x').notNull().default(0),
  y: real('y').notNull().default(0),
  z: real('z').notNull().default(0),
  rotationY: real('rotation_y').notNull().default(0),
  scale: real('scale').notNull().default(1),
  primaryColor: text('primary_color').notNull(),
  accentColor: text('accent_color').notNull(),
  linkedNoteId: text('linked_note_id').references(
    () => knowledgeNotes.id,
    { onDelete: 'set null' },
  ),
  updatedAt: text('updated_at').notNull(),
},
(t) => [index('idx_room_items_room').on(t.roomId)]);

export const knowledgeNotes = sqliteTable('knowledge_notes', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  content: text('content').notNull(),
  tagsJson: text('tags_json').notNull().default('[]'),
  pinned: integer('pinned').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
},
(t) => [index('idx_knowledge_notes_room').on(t.roomId)]);

export const knowledgeResources = sqliteTable('knowledge_resources', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  kind: text('kind').notNull().default('link'),
  urlOrRef: text('url_or_ref').notNull(),
  summary: text('summary').notNull().default(''),
  updatedAt: text('updated_at').notNull(),
},
(t) => [index('idx_knowledge_resources_room').on(t.roomId)]);

export const roomTasks = sqliteTable('room_tasks', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  completed: integer('completed').notNull().default(0),
  priority: text('priority').notNull().default('medium'),
  dueDate: text('due_date'),
  updatedAt: text('updated_at').notNull(),
},
(t) => [index('idx_room_tasks_room').on(t.roomId)]);

export const workflows = sqliteTable('workflows', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  stateFieldsJson: text('state_fields_json').notNull(),
  nodesJson: text('nodes_json').notNull(),
  edgesJson: text('edges_json').notNull(),
  isActive: integer('is_active').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
});

export const chatMessages = sqliteTable('chat_messages', {
  id: text('id').primaryKey(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  timestamp: text('timestamp').notNull(),
  stepsJson: text('steps_json'),
  visitedRoomsJson: text('visited_rooms_json'),
  suggestedTasksJson: text('suggested_tasks_json'),
  suggestedNoteJson: text('suggested_note_json'),
  suggestedTaskUpdatesJson: text('suggested_task_updates_json'),
  suggestedNoteUpdatesJson: text('suggested_note_updates_json'),
  hitlJson: text('hitl_json'),
  isIntake: integer('is_intake').notNull().default(0),
  threadId: text('thread_id'),
  sortOrder: integer('sort_order').notNull().default(0),
},
(t) => [index('idx_chat_messages_sort').on(t.sortOrder)]);

/** Confirmed user profile facts; tombstones retain revisions for safe CAS. */
export const profileEntries = sqliteTable('profile_entries', {
  key: text('key').primaryKey(),
  value: text('value'),
  revision: integer('revision').notNull(),
  updatedAt: text('updated_at').notNull(),
  sourceProposalId: text('source_proposal_id').notNull(),
});

/** User-reviewed proposals are retained separately from confirmed facts. */
export const profileProposals = sqliteTable('profile_proposals', {
  id: text('id').primaryKey(),
  key: text('key').notNull(),
  operation: text('operation').notNull(),
  proposedValue: text('proposed_value'),
  reason: text('reason').notNull(),
  source: text('source').notNull(),
  baseRevision: integer('base_revision').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull(),
  decidedAt: text('decided_at'),
}, (t) => [index('idx_profile_proposals_status').on(t.status)]);

/** Replay protection retained independently of forgettable profile data. */
export const profileProposalOperations = sqliteTable('profile_proposal_operations', {
  operationHash: text('operation_hash').primaryKey(),
  proposalId: text('proposal_id').notNull(),
});

/**
 * Operational metadata for scoped child checkpoints. This is intentionally
 * separate from ManorState and has no FK to saved rooms: child rooms come
 * only from the shipped default catalog, including on legacy databases.
 */
export const childThreads = sqliteTable('child_threads', {
  threadId: text('thread_id').primaryKey(),
  sessionId: text('session_id').notNull(),
  roomId: text('room_id').notNull(),
  scopeVersion: integer('scope_version').notNull(),
  scopeFingerprint: text('scope_fingerprint').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => [
  index('idx_child_threads_session').on(t.sessionId),
  index('idx_child_threads_expiry').on(t.expiresAt),
]);

/** Parent-controlled video skill and approved sources, stored as one bounded document. */
export const videoLibrary = sqliteTable('video_library', {
  id: text('id').primaryKey(),
  revision: integer('revision').notNull().default(0),
  settingsJson: text('settings_json').notNull(),
  entriesJson: text('entries_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});
