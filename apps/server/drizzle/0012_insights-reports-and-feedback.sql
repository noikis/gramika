CREATE TABLE `mistake_feedback` (
	`mistake_id` integer PRIMARY KEY NOT NULL,
	`reason` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`mistake_id`) REFERENCES `mistakes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `weekly_analysis_reports` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language` text NOT NULL,
	`week_start` text NOT NULL,
	`snapshot_json` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weekly_analysis_report_scope` ON `weekly_analysis_reports` (`user_id`,`language`,`week_start`);