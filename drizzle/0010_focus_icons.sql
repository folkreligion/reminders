ALTER TABLE "categories" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "focused" boolean DEFAULT false NOT NULL;