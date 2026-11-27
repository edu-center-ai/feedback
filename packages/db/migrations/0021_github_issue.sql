CREATE TABLE `github_issue` (
	`post_id` integer PRIMARY KEY NOT NULL,
	`repository` text NOT NULL,
	`number` integer,
	`started_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON UPDATE no action ON DELETE cascade
);
