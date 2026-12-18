CREATE TABLE `child_threads` (
	`thread_id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`room_id` text NOT NULL,
	`scope_version` integer NOT NULL,
	`scope_fingerprint` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_child_threads_session` ON `child_threads` (`session_id`);--> statement-breakpoint
CREATE INDEX `idx_child_threads_expiry` ON `child_threads` (`expires_at`);