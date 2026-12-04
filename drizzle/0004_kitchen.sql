ALTER TABLE "categories" ADD COLUMN "kind" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "expires_on" date;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "storage" text;--> statement-breakpoint
-- Existing book/movie categories become lists (dates hidden behind a toggle).
UPDATE "categories" SET "kind" = 'list' WHERE "name" ~* '\m(movies?|books?|films?|reading|to read|watch ?list|shows?|tv)\M';--> statement-breakpoint
-- A category already named like a kitchen becomes the Kitchen.
UPDATE "categories" SET "kind" = 'kitchen' WHERE "name" ~* '^(kitchen|pantry|fridge|food|leftovers)$';--> statement-breakpoint
-- Everyone else gets a Kitchen category.
INSERT INTO "categories" ("user_id", "name", "color", "position", "kind")
SELECT u."id", 'Kitchen', '#16a34a', COALESCE((SELECT max(c."position") + 1 FROM "categories" c WHERE c."user_id" = u."id"), 0), 'kitchen'
FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "categories" c WHERE c."user_id" = u."id" AND c."kind" = 'kitchen');
