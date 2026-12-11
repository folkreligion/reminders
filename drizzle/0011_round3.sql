ALTER TABLE "categories" ADD COLUMN "sub_layout" text DEFAULT 'list' NOT NULL;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "position" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_parent_id_reminders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."reminders"("id") ON DELETE cascade ON UPDATE no action;