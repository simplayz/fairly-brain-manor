CREATE TABLE `video_library` (
	`id` text PRIMARY KEY,
	`revision` integer DEFAULT 0 NOT NULL,
	`settings_json` text NOT NULL,
	`entries_json` text NOT NULL,
	`updated_at` text NOT NULL
);
