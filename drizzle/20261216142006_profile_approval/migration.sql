CREATE TABLE `profile_entries` (
	`key` text PRIMARY KEY,
	`value` text,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	`source_proposal_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profile_proposals` (
	`id` text PRIMARY KEY,
	`key` text NOT NULL,
	`operation` text NOT NULL,
	`proposed_value` text,
	`reason` text NOT NULL,
	`source` text NOT NULL,
	`base_revision` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`decided_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_profile_proposals_status` ON `profile_proposals` (`status`);