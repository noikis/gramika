CREATE TABLE `__new_corrections` (
    `id` text PRIMARY KEY NOT NULL,
    `user_id` text,
    `created_at` text NOT NULL,
    `last_used_at` text DEFAULT '' NOT NULL,
    `deleted_at` text,
    `original_text` text NOT NULL,
    `language` text DEFAULT 'ru' NOT NULL,
    FOREIGN KEY (`user_id`) REFERENCES `user`(`id`)
        ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_corrections` (
    "id",
    "user_id",
    "created_at",
    "last_used_at",
    "deleted_at",
    "original_text",
    "language"
)
SELECT
    "id",
    "user_id",
    "created_at",
    "last_used_at",
    "deleted_at",
    "original_text",
    "language"
FROM `corrections`;
--> statement-breakpoint
DROP TABLE `corrections`;
--> statement-breakpoint
ALTER TABLE `__new_corrections` RENAME TO `corrections`;
--> statement-breakpoint
CREATE TEMP TABLE __correction_fk_check (
    violations INTEGER CHECK (violations = 0)
);
--> statement-breakpoint
INSERT INTO __correction_fk_check
SELECT count(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE __correction_fk_check;