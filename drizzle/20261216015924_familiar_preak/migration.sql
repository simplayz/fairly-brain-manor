CREATE TABLE IF NOT EXISTS `chat_messages` (
	`id` text PRIMARY KEY,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`timestamp` text NOT NULL,
	`steps_json` text,
	`visited_rooms_json` text,
	`suggested_tasks_json` text,
	`suggested_note_json` text,
	`hitl_json` text,
	`is_intake` integer DEFAULT 0 NOT NULL,
	`thread_id` text,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `knowledge_notes` (
	`id` text PRIMARY KEY,
	`room_id` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`pinned` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_knowledge_notes_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `knowledge_resources` (
	`id` text PRIMARY KEY,
	`room_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text DEFAULT 'link' NOT NULL,
	`url_or_ref` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_knowledge_resources_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `manor_settings` (
	`id` text PRIMARY KEY,
	`version` integer DEFAULT 1 NOT NULL,
	`manor_name` text NOT NULL,
	`theme_id` text DEFAULT 'rosewater' NOT NULL,
	`roof_color` text NOT NULL,
	`roof_accent_color` text NOT NULL,
	`exterior_wall_color` text NOT NULL,
	`shutter_color` text NOT NULL,
	`enable_floor_3` integer DEFAULT 0 NOT NULL,
	`fairy_json` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `room_items` (
	`id` text PRIMARY KEY,
	`room_id` text NOT NULL,
	`type` text NOT NULL,
	`label` text NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`z` real DEFAULT 0 NOT NULL,
	`rotation_y` real DEFAULT 0 NOT NULL,
	`scale` real DEFAULT 1 NOT NULL,
	`primary_color` text NOT NULL,
	`accent_color` text NOT NULL,
	`linked_note_id` text,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_room_items_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_room_items_linked_note_id_knowledge_notes_id_fk` FOREIGN KEY (`linked_note_id`) REFERENCES `knowledge_notes`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `room_tasks` (
	`id` text PRIMARY KEY,
	`room_id` text NOT NULL,
	`title` text NOT NULL,
	`completed` integer DEFAULT 0 NOT NULL,
	`priority` text DEFAULT 'medium' NOT NULL,
	`due_date` text,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_room_tasks_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rooms` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`floor` integer DEFAULT 1 NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`bounds_json` text NOT NULL,
	`wall_color` text NOT NULL,
	`trim_color` text NOT NULL,
	`rug_color` text NOT NULL,
	`floor_material` text DEFAULT 'oak' NOT NULL,
	`lamp_intensity` real DEFAULT 1.4 NOT NULL,
	`sub_agent_name` text NOT NULL,
	`sub_agent_role` text NOT NULL,
	`system_prompt` text NOT NULL,
	`is_custom` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `workflows` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`state_fields_json` text NOT NULL,
	`nodes_json` text NOT NULL,
	`edges_json` text NOT NULL,
	`is_active` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_chat_messages_sort` ON `chat_messages` (`sort_order`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_knowledge_notes_room` ON `knowledge_notes` (`room_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_knowledge_resources_room` ON `knowledge_resources` (`room_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_room_items_room` ON `room_items` (`room_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_room_tasks_room` ON `room_tasks` (`room_id`);