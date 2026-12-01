CREATE TABLE `analysis_activations` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `analysis_settings`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analysis_activations_user` ON `analysis_activations` (`user_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `analysis_activations_open` ON `analysis_activations` (`user_id`) WHERE "analysis_activations"."ended_at" IS NULL;--> statement-breakpoint
CREATE TABLE `analysis_attempt_items` (
	`attempt_id` text NOT NULL,
	`analysis_id` integer NOT NULL,
	`request_id` text NOT NULL,
	PRIMARY KEY(`attempt_id`, `analysis_id`),
	FOREIGN KEY (`attempt_id`) REFERENCES `analysis_attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`analysis_id`) REFERENCES `correction_analyses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`request_id`) REFERENCES `model_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analysis_attempt_items_analysis` ON `analysis_attempt_items` (`analysis_id`);--> statement-breakpoint
CREATE TABLE `analysis_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`claimed_at` integer NOT NULL,
	`lease_until` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`requested_model` text NOT NULL,
	`returned_model` text,
	`duration_ms` integer,
	`input_tokens` integer,
	`output_tokens` integer,
	`total_tokens` integer,
	`item_count` integer,
	`estimated_input_tokens` integer,
	`actual_cost_usd` real,
	`reserved_micros` integer NOT NULL,
	`outcome` text,
	`failure_code` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analysis_single_active_attempt` ON `analysis_attempts` ((1)) WHERE "analysis_attempts"."finished_at" IS NULL;--> statement-breakpoint
CREATE INDEX `analysis_attempts_budget_window` ON `analysis_attempts` (`started_at`);--> statement-breakpoint
CREATE TABLE `analysis_dirty_corrections` (
	`correction_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`correction_id`) REFERENCES `corrections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `analysis_settings`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analysis_dirty_scope` ON `analysis_dirty_corrections` (`user_id`,`language`,`created_at`,`correction_id`);--> statement-breakpoint
CREATE TABLE `analysis_runtime` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_daily_slot` integer,
	`daily_active` integer DEFAULT false NOT NULL,
	`sequence` integer DEFAULT 0 NOT NULL,
	`manual_streak` integer DEFAULT 0 NOT NULL,
	`blocked_configuration` text
);
--> statement-breakpoint
CREATE TABLE `analysis_scopes` (
	`user_id` text NOT NULL,
	`language` text NOT NULL,
	`scan_date` text,
	`scan_id` text,
	`scan_complete` integer DEFAULT false NOT NULL,
	`manual_requested` integer DEFAULT false NOT NULL,
	`last_served` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `language`),
	FOREIGN KEY (`user_id`) REFERENCES `analysis_settings`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `analysis_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`include_punctuation` integer DEFAULT true NOT NULL,
	`prioritize_recent` integer DEFAULT true NOT NULL,
	`weekly_reports_enabled` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `analysis_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language` text NOT NULL,
	`submitted_at` text NOT NULL,
	`representative_request_id` text,
	`analysis_id` integer,
	FOREIGN KEY (`id`) REFERENCES `corrections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `analysis_settings`(`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`representative_request_id`) REFERENCES `model_requests`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`analysis_id`) REFERENCES `correction_analyses`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `analysis_submission_scope` ON `analysis_submissions` (`user_id`,`language`,`submitted_at`,`id`);--> statement-breakpoint
CREATE TABLE `correction_analyses` (
	`id` integer PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`source_request_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`manual_retries` integer DEFAULT 0 NOT NULL,
	`retry_at` integer,
	`claim_id` text,
	`failure_code` text,
	`failure_retryable` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	`requested_model` text,
	`returned_model` text,
	`analysis_version` text,
	`prompt_version` text,
	`taxonomy_version` integer,
	FOREIGN KEY (`submission_id`) REFERENCES `analysis_submissions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_request_id`) REFERENCES `model_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`claim_id`) REFERENCES `analysis_attempts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analysis_source_request` ON `correction_analyses` (`source_request_id`);--> statement-breakpoint
CREATE INDEX `analysis_pair_submission` ON `correction_analyses` (`submission_id`);--> statement-breakpoint
CREATE INDEX `analysis_retry` ON `correction_analyses` (`status`,`retry_at`);--> statement-breakpoint
CREATE INDEX `analysis_claim` ON `correction_analyses` (`claim_id`);--> statement-breakpoint
CREATE TABLE `mistakes` (
	`id` integer PRIMARY KEY NOT NULL,
	`analysis_id` integer NOT NULL,
	`rule_id` text NOT NULL,
	`spans_json` text NOT NULL,
	`dismissed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`analysis_id`) REFERENCES `correction_analyses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mistakes_analysis_rule` ON `mistakes` (`analysis_id`,`rule_id`);--> statement-breakpoint
ALTER TABLE `corrections` ADD `analysis_original` text GENERATED ALWAYS AS (trim(
  replace(replace("original_text", char(13, 10), char(10)), char(13), char(10)),
  char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197,
       8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)
)) VIRTUAL;--> statement-breakpoint
CREATE INDEX `corrections_analysis_original` ON `corrections` (`user_id`,`language`,`analysis_original`,`created_at`,`id`) WHERE "corrections"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `corrections_analysis_scan` ON `corrections` (`user_id`,`language`,`created_at`,`id`);--> statement-breakpoint
ALTER TABLE `model_requests` ADD `analysis_approved` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `model_requests_correction` ON `model_requests` (`correction_id`);
--> statement-breakpoint
-- A small durable marker keeps history discovery off the correction request path.
CREATE TRIGGER `analysis_queue_strict_result`
AFTER UPDATE OF `status` ON `model_requests`
WHEN new.status = 'succeeded' AND old.status <> new.status AND new.mode = 'strict'
BEGIN
  INSERT OR IGNORE INTO analysis_dirty_corrections (correction_id, user_id, language, created_at)
  SELECT c.id, c.user_id, c.language, c.created_at FROM corrections c
  JOIN analysis_scopes s ON s.user_id = c.user_id AND s.language = c.language
  WHERE c.id = new.correction_id AND c.deleted_at IS NULL;
END;
--> statement-breakpoint
-- The legacy correction tables have non-cascading foreign keys. Delete their
-- owned records in the same statement as account removal.
CREATE TRIGGER `delete_owned_correction_history`
BEFORE DELETE ON `user`
BEGIN
  DELETE FROM explanations WHERE request_id IN (
    SELECT r.id FROM model_requests r JOIN corrections c ON c.id = r.correction_id
    WHERE c.user_id = old.id
  );
  DELETE FROM explanation_attempts WHERE request_id IN (
    SELECT r.id FROM model_requests r JOIN corrections c ON c.id = r.correction_id
    WHERE c.user_id = old.id
  );
  DELETE FROM model_requests WHERE correction_id IN (SELECT id FROM corrections WHERE user_id = old.id);
  DELETE FROM corrections WHERE user_id = old.id;
END;
--> statement-breakpoint
CREATE TEMP TABLE __analysis_fk_check (violations INTEGER CHECK (violations = 0));
--> statement-breakpoint
INSERT INTO __analysis_fk_check SELECT count(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE __analysis_fk_check;
